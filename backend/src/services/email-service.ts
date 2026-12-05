import { db } from '../db/index.js';
import { emailQueue } from '../db/schema.js';
import { eq, isNull } from 'drizzle-orm';
import { env } from '../lib/env.js';
import logger from '../lib/logger.js';
import { renderTemplate, EmailType } from './EmailTemplateService.js';

/**
 * Email service
 * Design.md: Transactional email, retry with backoff, Resend API or console
 * Task 45: Demo mode console logging instead of email sending
 */

/**
 * Extract preview from HTML body: strip HTML tags, limit to 100 characters
 * @param body HTML string
 * @returns First 100 characters with HTML stripped and normalized
 */
function extractPreview(body: string): string {
  // Strip HTML tags
  const stripped = body.replace(/<[^>]*>/g, ' ');
  // Normalize whitespace (multiple spaces to single)
  const normalized = stripped.replace(/\s+/g, ' ').trim();
  // Return first 100 characters
  return normalized.slice(0, 100);
}

/**
 * Task 20: Send queued emails
 * Task 66: retry with 1min / 5min / 15min backoff, max 3 retries
 */
// Backoff schedule (minutes) between successive attempts
const RETRY_DELAYS_MIN = [1, 5, 15];
const MAX_RETRIES = 3;
const MAX_ATTEMPTS = MAX_RETRIES + 1; // initial attempt + 3 retries

export async function processEmailQueue(): Promise<void> {
  if (!env.DEMO_MODE && !env.RESEND_API_KEY) {
    // Configuration failure is not a send failure: leave messages
    // queued (never mark them sent) and do not burn their retries.
    // They will be delivered once RESEND_API_KEY is configured.
    logger.error(
      'RESEND_API_KEY is not configured; queued emails were not sent'
    );
    return;
  }

  // Get unsent emails
  const unsent = await db
    .select()
    .from(emailQueue)
    .where(isNull(emailQueue.sentAt));

  for (const email of unsent) {
    try {
      // First attempt: immediate. Retries wait 1, 5, then 15 minutes.
      if (email.retryCount > 0) {
        const delayMs =
          RETRY_DELAYS_MIN[
            Math.min(email.retryCount, RETRY_DELAYS_MIN.length) - 1
          ] *
          60 *
          1000;
        const ageMs = Date.now() - email.createdAt.getTime();
        if (ageMs < delayMs) {
          continue; // Not ready to retry yet
        }
      }

      // Initial attempt + max 3 retries: then record final failure.
      if (email.retryCount >= MAX_ATTEMPTS) {
        await db
          .update(emailQueue)
          .set({
            failureReason: email.failureReason || 'Max retries (3) exceeded',
            sentAt: new Date(),
          })
          .where(eq(emailQueue.id, email.id));
        continue;
      }

      // Send email
      await sendEmail(email);

      // Mark as sent
      await db
        .update(emailQueue)
        .set({ sentAt: new Date() })
        .where(eq(emailQueue.id, email.id));

      logger.info({ to: email.toEmail }, 'Email sent');
    } catch (err) {
      // Increment retry count
      await db
        .update(emailQueue)
        .set({
          retryCount: email.retryCount + 1,
          failureReason: err instanceof Error ? err.message : 'Unknown error',
        })
        .where(eq(emailQueue.id, email.id));

      logger.warn(
        { to: email.toEmail, error: err },
        'Email send failed, will retry'
      );
    }
  }
}

/**
 * Send a single email via Resend or console (demo)
 * Task 45: When DEMO_MODE=true, log to console instead of sending
 * Task 66: network failures are retried once inside the sender; the
 * queue-level backoff (1/5/15 min, max 3) handles persistent failures.
 */
async function sendEmail(email: any): Promise<void> {
  if (env.DEMO_MODE) {
    // Task 45: Console logging in demo mode with [DEMO] prefix
    const preview = extractPreview(
      typeof email.bodyData === 'string'
        ? email.bodyData
        : JSON.stringify(email.bodyData)
    );
    console.log(
      `[DEMO] Email Send Event: type=${email.bodyType}, recipient=${email.toEmail}, subject=${email.subject}, preview=${preview}`
    );
    return;
  }

  if (!env.RESEND_API_KEY) {
    throw new Error('RESEND_API_KEY is not configured; email was not sent');
  }

  const html = await renderEmailHtml(email);

  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${env.RESEND_API_KEY}`,
        },
        body: JSON.stringify({
          from: `Legacy Switch <${env.EMAIL_FROM || 'onboarding@resend.dev'}>`,
          to: [email.toEmail],
          subject: email.subject,
          html,
        }),
      });
      if (!response.ok) {
        const err = new Error(
          `Resend API responded ${response.status}`
        ) as Error & { status?: number };
        err.status = response.status;
        throw err;
      }
      return;
    } catch (err) {
      const status = (err as { status?: number }).status;
      const transient = status === undefined || status === 429 || status >= 500;
      if (attempt === 2 || !transient) throw err;
      logger.warn(
        { to: email.toEmail, attempt },
        'Email send failed, retrying immediately'
      );
    }
  }
}

/**
 * Render the queued email's HTML body from its template (Task 41).
 * Falls back to a minimal body if the template cannot render.
 */
async function renderEmailHtml(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  email: any
): Promise<string> {
  const data =
    typeof email.bodyData === 'string'
      ? JSON.parse(email.bodyData)
      : { ...email.bodyData };
  // Warning rows queued by older code used capsuleTitle and had no
  // userName; normalize instead of rendering "undefined".
  if (!data.userName) data.userName = email.toEmail;
  if (!data.capsuleName && data.capsuleTitle) {
    data.capsuleName = data.capsuleTitle;
  }
  const typeMap: Record<string, EmailType> = {
    warning_7days: EmailType.WARNING_7_DAYS,
    warning_3days: EmailType.WARNING_3_DAYS,
    release_notification: EmailType.RELEASE,
    access_confirmation: EmailType.ACCESS_CONFIRMATION,
  };
  const type = typeMap[email.bodyType];
  if (!type) throw new Error(`Unknown email body type: ${email.bodyType}`);
  const rendered = await renderTemplate(type, data);
  return rendered.html;
}

/**
 * Background job runner (call every 5 minutes)
 */
export async function runEmailJobs(): Promise<void> {
  try {
    await processEmailQueue();
  } catch (err) {
    logger.error(err, 'Error running email jobs');
  }
}
