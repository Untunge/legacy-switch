# Legacy Switch: User Guide

This guide is for anyone using Legacy Switch, whether you are leaving a message or receiving one. No technical knowledge is needed.

Contents

1. [What Legacy Switch is](#1-what-legacy-switch-is)
2. [Quick start](#2-quick-start)
3. [Creating an account](#3-creating-an-account)
4. [Creating a capsule](#4-creating-a-capsule)
5. [Contacts and passphrases](#5-contacts-and-passphrases)
6. [Checking in, and the grace period](#6-checking-in-and-the-grace-period)
7. [If you receive a release link](#7-if-you-receive-a-release-link)
8. [The audit log](#8-the-audit-log)
9. [Demo mode](#9-demo-mode)
10. [FAQ](#10-faq)

---

## 1. What Legacy Switch is

Legacy Switch is a digital "dead man's switch". You write something important and lock it in a **capsule**: account instructions, a final message, where documents are kept, or anything you want certain people to have if you can no longer share it yourself.

Then you **check in** from time to time, which tells the system you are fine. If you stop checking in, the system first warns you. If you still do not respond, it sends a **release link** to the people you chose (your **contacts**). They open the link, enter a passphrase you gave them, and read your capsule.

In short:

1. You write and lock a capsule.
2. You check in regularly.
3. If you go silent, your contacts are given access.

## 2. Quick start

1. Create an account.
2. Click **Create Capsule**.
3. Write your content, choose a passphrase, and pick how often you will check in.
4. Add at least one trusted contact.
5. Tell your contact the passphrase in person or by phone (not by email or in the app).
6. Check in whenever you are reminded.

## 3. Creating an account

1. Open the app and choose **Create Account** (the link on the login page).
2. Enter your email address and a password. The password must be at least 8 characters long.
3. Submit the form. You are then taken to your dashboard, called **Your Capsules**.

Later, log in with the same email and password. Use **Logout** (top right) when you are on a shared computer.

Your account password and your capsule passphrase are two different things. The account password lets you into the app. The capsule passphrase locks and unlocks the content of a capsule.

## 4. Creating a capsule

On the dashboard click **Create Capsule** and fill in:

| Field | What to enter |
| --- | --- |
| **Title** | A short name, such as "If something happens". Your contacts will see it. |
| **Description** | Optional notes for yourself. |
| **Content** | The message or information you want to pass on. |
| **Passphrase** and **Confirm Passphrase** | A secret phrase of at least 8 characters. It locks your content. |
| **Check-in Interval** | How often you promise to check in: **Daily**, **Weekly** or **Monthly**. |
| **Trusted Contacts** | The people who will receive access (see the next section). |

Then click **Save Capsule**.

How your content is protected: your content is locked (encrypted) in your web browser before it is sent anywhere. The server stores only the locked version and never receives your passphrase. This also means **nobody can recover your content if the passphrase is lost**, not even the people running the service.

Tips for the content:

- Do not put full passwords in the capsule if you can avoid it. Point to where they are kept (for example "the master password for my password manager is in the safe").
- Write for the reader. Explain what to do first.
- You can edit a capsule later (**Edit**). To change the content you must enter the passphrase to unlock it first.

Pick the interval you will actually keep. A daily interval offers the quickest release but needs the most effort. A monthly interval is easier but means a longer wait.

## 5. Contacts and passphrases

A contact is a person who will receive your release link. In the **Trusted Contacts** box of the capsule form, enter:

- **Email** (required). The release link is sent here.
- **Name** (optional).
- **Contact passphrase** (required, at least 8 characters). The contact types this to open the link.

Click **Add Contact**. You can add several contacts, and remove one with **Remove**. Each contact gets their own private link.

**Each contact can have their own passphrase.** When you add a contact, your browser wraps the capsule passphrase under that contact's passphrase, so the contact does not need the capsule passphrase itself. Contacts added before this feature existed still need the capsule passphrase; remove and re-add them to switch. If you change a capsule passphrase, remove and re-add its contacts so their wrapped passphrases stay valid.

**How to share the passphrase:** tell your contact in person, by phone, or on paper kept somewhere safe. Do not send it in the same email as anything else about Legacy Switch. The release email deliberately does **not** contain the passphrase.

**Tell your contacts in advance.** Let them know Legacy Switch exists, what a message from it looks like, and that you have given them a passphrase. Otherwise they may ignore the email as spam.

## 6. Checking in, and the grace period

### Checking in

Open a capsule from the dashboard and click **✓ Check In**. The timer restarts for a full interval from that moment. Checking in takes a few seconds.

A capsule has one of three states:

| State | Meaning |
| --- | --- |
| **Active** | The timer is running. Everything is normal. |
| **Grace period** | You missed your check-in. You have a final window to respond. |
| **Released** | The grace period ended. Contacts have been sent their links. |

### Grace period

If the interval passes without a check-in, the capsule does not release immediately. It enters a **7-day grace period**, and you are sent a warning email. During the grace period you can still check in. A single check-in puts the capsule back to **Active**.

If the 7 days pass without a check-in, the capsule is **released**: each contact gets an email with their own release link.

Example for a weekly capsule: you check in on the 1st. You miss the 8th. The grace period runs from the 8th to the 15th. On the 15th the capsule is released.

The dashboard lists capsules by urgency. Capsules in the grace period show first.

### After a release

A released capsule cannot be checked in again. Release links are valid for 30 days and work once each.

### If you are going to be away

Check in just before you leave. Choose a longer interval for a long trip, or ask a contact to check on you. Remember that you have the grace period as extra time, but do not depend on it.

## 7. If you receive a release link

This section is for contacts. Someone chose you to receive their Legacy Switch capsule.

1. You get an email with the subject "Your Legacy Capsule: ... Has Been Released". It contains a link.
2. Open the link. You see a page titled **Legacy Capsule**.
3. Type the passphrase the capsule owner gave you earlier and click **Unlock Content**.
4. The capsule opens in your browser. Read it and save anything you need.

Things to know:

- **The link works once.** After you open the capsule, the link stops working. Copy or write down what you need before closing the page.
- **Links expire** 30 days after they are sent.
- **Wrong passphrase:** after 10 wrong tries the link is locked for 15 minutes. Check the passphrase with whoever else the owner trusted, and try again later.
- **Do not forward the link.** Anyone with both the link and the passphrase can open the capsule.
- The capsule owner is notified by email that the capsule was opened.
- If you cannot find the passphrase, the content cannot be recovered by anyone. See the FAQ.

## 8. The audit log

The audit log is a history of what has happened to a capsule, such as when it was created, each check-in, when the grace period began, when it was released, and when a contact opened it.

To see it, open a capsule and click **Audit**. Each entry shows the action, what it relates to, and the date and time.

The entries are chained together cryptographically, so changing or deleting an old entry would break the chain and mark the entries as **TAMPERED**. This gives you a trustworthy record, for example to confirm whether and when someone accessed your capsule.

Use the **Verify Hash Chain** button on that page to recompute the chain. It reports how many entries were checked and whether any failed verification; tampered entries also carry a **TAMPERED** badge.

## 9. Demo mode

Some installations run in demo mode so that people can try Legacy Switch without waiting days.

- Log in with **judge@demo.local** and password **demo**.
- The account contains three sample capsules: one active, one in its grace period (it will release within about a minute), and one already released.
- Timers run about 1,000 times faster than normal. A "weekly" capsule runs out in about 10 minutes.
- No real emails are sent in demo mode. Messages are only written to the server's log.
- Sample capsule passphrase for the demo contacts: `demopass123`.
- Do not store real information in a demo installation.

The public demo is at https://legacy-switchbackend-production.up.railway.app

## 10. FAQ

**Is my content private?**
Your content is locked in your browser using your passphrase before it is sent. The server stores only the locked version. The people running the service cannot read it.

**What if I forget my capsule passphrase?**
The content cannot be recovered. There is no reset. Keep the passphrase somewhere safe, and make sure at least one trusted contact knows it.

**What if I forget my account password?**
There is no self-service password reset in the app at this time. Your capsules are still protected by their own passphrases.

**What if I am ill, or travelling, and cannot check in?**
You have the grace period (7 days) after each missed interval. For longer absences, choose a longer interval or ask someone to help you check in. If a capsule is released by mistake, the contact has already received the link, so choose your interval with care.

**Can I stop a release?**
Yes, until it happens. Check in at any time during the active or grace period. Once a capsule is **Released**, the links have been sent and it cannot be undone.

**Can I delete a capsule?**
Yes. Open it and click **Delete**.

**Can I change who receives it?**
Yes. Open the capsule, click **Edit**, and add or remove contacts. Removing a contact also cancels any link already created for them.

**How many contacts can I add?**
You can add several to each capsule. Each gets a separate link and can open it once.

**Does the contact need an account?**
No. They only need the link and the passphrase.

**Why does my contact see "Decryption failed"?**
The passphrase they typed is not the contact passphrase you set for them (or, for a legacy contact, not the capsule passphrase). See [Contacts and passphrases](#5-contacts-and-passphrases).

**I did not get the warning email.**
Check your spam folder. Make sure the email on your account is right. Email delivery depends on how the service has been set up. Do not rely on email alone: put a reminder in your calendar to check in.

**Can the service read my capsule or give it to someone else?**
It cannot read the content without your passphrase. It only releases a capsule to the contacts you set up, using one-time links that also require the passphrase.

**How secure is it?**
Content is encrypted in your browser (a standard method called AES-GCM, with a key derived from your passphrase). Account and contact passphrases are stored only as one-way hashes, and the capsule passphrase is stored only wrapped under each contact's passphrase. Connections use HTTPS. Sign-in attempts and passphrase guesses are rate limited. Every important action is logged in the tamper-evident audit log.

**Is this a replacement for a will or legal advice?**
No. Legacy Switch is a way to pass on information and instructions. It has no legal standing. Speak to a lawyer about wills and estates.

**Who do I contact for help?**
Contact the person or organisation that runs your installation of Legacy Switch. For the open-source project, see the repository: https://github.com/Untunge/legacy-switch
