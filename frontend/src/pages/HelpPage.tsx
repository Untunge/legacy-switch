import React from 'react';
import { Link } from 'react-router-dom';

/**
 * Task 68: in-app help pages linked from app navigation.
 * Content mirrors docs/USER-GUIDE.md in concise form.
 */
const HelpPage: React.FC = () => {
  return (
    <article className="max-w-3xl mx-auto space-y-8">
      <header>
        <h1 className="text-3xl font-bold text-purple-300 mb-3">Help</h1>
        <p className="text-gray-300">
          Legacy Switch is a digital dead man&apos;s switch. You lock important
          information in a capsule, check in regularly, and if you stop checking
          in, your trusted contacts receive a one-time release link.
        </p>
      </header>

      <section aria-labelledby="help-quick-start">
        <h2
          id="help-quick-start"
          className="text-2xl font-semibold text-purple-300 mb-3"
        >
          Quick start
        </h2>
        <ol className="list-decimal pl-6 space-y-2 text-gray-300">
          <li>Create an account or log in.</li>
          <li>
            Choose <strong>Create Capsule</strong> and write your content.
          </li>
          <li>Choose a capsule passphrase and a check-in interval.</li>
          <li>Add at least one trusted contact.</li>
          <li>
            Tell each contact their own contact passphrase in person or by
            phone. Do not send it in the release email.
          </li>
          <li>Check in whenever you are reminded.</li>
        </ol>
      </section>

      <section aria-labelledby="help-capsules">
        <h2
          id="help-capsules"
          className="text-2xl font-semibold text-purple-300 mb-3"
        >
          Capsules and passphrases
        </h2>
        <div className="space-y-3 text-gray-300">
          <p>
            Your content is encrypted in your browser before it is sent to the
            server. The server stores only ciphertext and cannot recover your
            content if the capsule passphrase is lost.
          </p>
          <p>
            Each contact can have a different passphrase from the capsule
            passphrase. When you add a contact, your browser wraps the capsule
            passphrase under that contact&apos;s passphrase; the server stores
            only the wrapped blob. Contacts added before this feature existed
            still need the capsule passphrase itself.
          </p>
          <p>
            If you change a capsule passphrase, remove and re-add its contacts
            so each contact receives a newly wrapped passphrase.
          </p>
        </div>
      </section>

      <section aria-labelledby="help-checkin">
        <h2
          id="help-checkin"
          className="text-2xl font-semibold text-purple-300 mb-3"
        >
          Checking in and the grace period
        </h2>
        <div className="space-y-3 text-gray-300">
          <p>
            Open a capsule and choose <strong>Check In</strong> to restart its
            timer. If an interval passes, the capsule enters a 7-day grace
            period and you can still check in. If the grace period also passes,
            the capsule is released to its contacts.
          </p>
          <p>
            Release links are valid for 30 days and work once. After 10 wrong
            passphrase attempts, verification for that contact is locked for 15
            minutes.
          </p>
        </div>
      </section>

      <section aria-labelledby="help-release">
        <h2
          id="help-release"
          className="text-2xl font-semibold text-purple-300 mb-3"
        >
          If you received a release link
        </h2>
        <ol className="list-decimal pl-6 space-y-2 text-gray-300">
          <li>Open the link from your email.</li>
          <li>Enter the passphrase the capsule owner gave you.</li>
          <li>Read and save the content before closing the page.</li>
        </ol>
        <p className="text-gray-300 mt-3">
          The link works once. Do not forward it: anyone with both the link and
          the passphrase can open the capsule.
        </p>
      </section>

      <section aria-labelledby="help-audit">
        <h2
          id="help-audit"
          className="text-2xl font-semibold text-purple-300 mb-3"
        >
          Audit log
        </h2>
        <p className="text-gray-300">
          The audit log records capsule creation, check-ins, grace-period and
          release events, and contact access. Entries are hash-chained; use{' '}
          <strong>Verify Hash Chain</strong> on the audit page to recompute the
          chain and see whether any entry was tampered with.
        </p>
      </section>

      <section aria-labelledby="help-faq">
        <h2
          id="help-faq"
          className="text-2xl font-semibold text-purple-300 mb-3"
        >
          Frequently asked questions
        </h2>
        <div className="space-y-3">
          <details className="bg-gray-800 border border-gray-700 rounded-lg p-4">
            <summary className="font-semibold text-gray-100 cursor-pointer">
              What if I forget my capsule passphrase?
            </summary>
            <p className="text-gray-300 mt-2">
              The content cannot be recovered. There is no reset, because
              encryption happens in your browser.
            </p>
          </details>
          <details className="bg-gray-800 border border-gray-700 rounded-lg p-4">
            <summary className="font-semibold text-gray-100 cursor-pointer">
              Can I stop a release?
            </summary>
            <p className="text-gray-300 mt-2">
              Yes, by checking in while the capsule is active or in its grace
              period. Once released, links have been sent and the release cannot
              be undone.
            </p>
          </details>
          <details className="bg-gray-800 border border-gray-700 rounded-lg p-4">
            <summary className="font-semibold text-gray-100 cursor-pointer">
              Does a contact need an account?
            </summary>
            <p className="text-gray-300 mt-2">
              No. A contact only needs the release link and the passphrase you
              gave them.
            </p>
          </details>
          <details className="bg-gray-800 border border-gray-700 rounded-lg p-4">
            <summary className="font-semibold text-gray-100 cursor-pointer">
              Is this a replacement for a will?
            </summary>
            <p className="text-gray-300 mt-2">
              No. Legacy Switch passes on information and instructions; it has
              no legal standing. Speak to a lawyer about wills and estates.
            </p>
          </details>
        </div>
      </section>

      <p className="text-gray-300">
        Ready to continue?{' '}
        <Link to="/dashboard" className="text-purple-300 underline">
          Go to your capsules
        </Link>
        .
      </p>
    </article>
  );
};

export default HelpPage;
