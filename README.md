# Saathi

A static class portal for GitHub Pages. The browser loads Supabase JS v2 from jsDelivr. There is no build command, Node server or package installation.

## Upgrade an existing Saathi project

Check Table Editor first. If your project already contains the original six Saathi tables and lacks subjects, follow these steps once. A fresh project uses section 1 instead.

1. Back up the current database. In SQL Editor start a new query with `begin;` on its own line.
2. Copy from the **SAATHI ACADEMICS UPGRADE** marker through the final `commit;` in [schema.sql](supabase/schema.sql). Paste below the first line and run the query. The migration expects the original Saathi constraints and policies.
3. Verify the buckets and publication described in section 1, then reload the app. Existing notices stay published. Global Maths, Physics and CS groups keep their history under Mathematics, Physics - Theory and Computer Science. The script seeds missing default groups.
4. Keep your project's existing public connection values and admin accounts. Until the new tables are available, the app can display old notices, chat and print requests. Notice submission and editing require the upgrade.

## 1. Create the backend

1. Create a fresh Free project in the [Supabase dashboard](https://supabase.com/dashboard). Choose a nearby region and keep the database password private.
2. Under Authentication → Providers, enable Email with password signup. Enable new user signups and email confirmation. Configure custom SMTP before inviting classmates. Supabase's built-in mailer restricts recipients and delivery rates.
3. In Authentication → URL Configuration, set the Site URL to `https://kismat1106.github.io/Saathi/`. Add that exact URL and, for local testing, `http://localhost:8000/` to Redirect URLs. Adjust the owner and repository name if using a fork. Keep the trailing slash.
4. Open SQL Editor → New query. Paste all of [supabase/schema.sql](supabase/schema.sql) and run it **once** before creating users. It runs in one transaction and expects a fresh project with the standard Supabase roles, schemas and publication. Existing permissive policies could grant unintended access on a shared project.
5. In Storage, verify that the script created **print-files** with Public disabled, a 10 MiB file limit and allowed MIME types `application/pdf`, `image/jpeg`, `image/png`. Also verify **assignments** is private, PDF only, 10 MiB. Leave the generated policies in place. Do not add public access. In Database → Publications, check that `supabase_realtime` includes messages, notices, assignments, print_requests, groups, subjects, teachers and sections.
6. Check that the Data API is enabled for the public schema. The script grants only the required table and column permissions to API roles.

## 2. Connect the frontend

From the project's Connect panel or Settings → API Keys, copy the project URL and publishable key (or legacy anon public key). For a new project replace the two existing string values in [js/config.js](js/config.js), in SUPABASE_URL and SUPABASE_ANON_KEY respectively. Every visitor can read this file. **Never include a secret key, service_role key or database password.**

From the repository root run the following command.

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

Open `http://localhost:8000/` in a modern browser. ES modules require HTTP or HTTPS. Sign up with your own email, full name and ASB, confirm the email and sign in.

## 3. Create the first admin

Find your confirmed account in Authentication → Users. Copy its UUID, replace YOUR_USER_UUID below and run this single statement in SQL Editor.

```sql
update public.profiles set role = 'admin' where id = 'YOUR_USER_UUID'::uuid returning id, email, role;
```

Verify the returned account and reload the portal. Admin → Users can promote or demote other accounts. Only promote trusted operators. Each admin has full queue access and can change other users' roles. Users cannot edit their own role. Reload after a role change to update navigation. Database policies apply immediately to new requests.

## 4. Publish on GitHub Pages

1. Commit the portal files, including the two public configuration values, and push to the main branch of kismat1106/Saathi. Keep index.html at the repository root.
2. In GitHub Settings → Pages → Build and deployment, select **Deploy from a branch**, **main**, **/ (root)** and Save. Use a public repository if required by your GitHub plan.
3. Wait for the Pages deployment in Actions, then open `https://kismat1106.github.io/Saathi/`. Verify sign-in and email confirmation from the deployed site. Navigation uses hashes so refreshing a tab works without server rewrites.

## 5. Verify with separate browser sessions

- Create another section in Admin → Groups, then create a group for it. Sign up a second student in a private browser window. Check that ASB students see global and ASB content only. An All notice is visible across sections.
- Pin a notice, edit it and verify live updates. Send messages between accounts in General, check sender names, then delete a message as admin. Deleting a group also removes its history.
- Submit a small PDF and a separate HTTPS sharing link as a student. Give the printer access to external documents. Check that another student cannot see these requests. Download the PDF from Admin → Print queue. Signed download URLs expire after 60 seconds.
- Move the job through Pending, Printing, Printed and Picked Up. Verify live status changes in the student's session. Cleanup is available after Picked Up or Rejected. It deletes the upload and retains the request record. External files stay with their provider.
- If live changes appear only after a minute, check the publication and the browser's WebSocket connection. Visible tabs periodically refresh as a fallback.

## 6. Academics and review tests

- Under Admin → Faculty, check the five subjects and eleven teachers. EGP stands for English General Paper. Reload open sessions after changing the roster.
- Create a Physics assignment in Practical with a teacher, due date and small PDF. Check that filtering by Theory hides it and Practical shows it. Test View PDF and Download.
- Submit a forwarded notice as a student. Verify a second student cannot see it. Under Admin → Review & Confirm, reject one test submission and use Review & edit to tag another, attach a PDF and choose Approve & Publish. Check that only the approved item appears in Notices. New admin submissions also require approval.
- Click Request Print from each published PDF. Check the title, change the copy count and submit. Verify the queue opens the same file, with a material_path and no duplicate in print-files. Replacing an attachment preserves the queued file for the admin. Cleanup buttons apply only to individual print uploads. Keep shared PDFs while any material or outstanding job uses them.
- Test with an actual student session. SQL Editor runs with elevated rights and cannot demonstrate student visibility by itself.

## 7. Optional inbound email webhook

The [Edge Function](supabase/functions/ingest-email/index.ts) accepts normalized JSON over HTTPS. A trusted server-side inbound mail relay must validate the provider's signature, extract plain text, deduplicate deliveries and transform Mailgun or Brevo payloads into the format below. Reviewers attach PDFs in the portal.

1. In Supabase Edge Function Secrets, set `INGEST_SECRET` to a private random token with at least 32 bytes of entropy. Store the same value in your relay's secret manager. Supabase provides the project URL and service role key to the function. Keep all three server credentials out of the frontend and repository.
2. With Supabase CLI installed, run these commands from the repository root, substituting your project reference.

```sh
supabase login
supabase functions deploy ingest-email --project-ref YOUR_PROJECT_REF --no-verify-jwt
```

3. The function checks the shared bearer token itself. Configure the relay to POST to `https://YOUR_PROJECT_REF.supabase.co/functions/v1/ingest-email` with `Content-Type: application/json` and an Authorization header containing `Bearer ` followed by the token. Send this JSON structure.

```json
{"subject":"Email subject","text":"Plain-text email body"}
```

4. Verify an unauthenticated request returns 401 and a valid request returns 202. Check Admin → Review & Confirm before publishing. The handler accepts a maximum 32 KiB request, 150 title characters and 6,000 body characters. It ignores caller-supplied status, role and attachment fields.

## Operating limits

Signup is open and section selection is self-reported. Email confirmation does not verify class membership. For a private class, restrict registration with a Supabase before-user-created hook or an approved enrollment list before sharing the site. Section names are public for signup. Profile email and sender names are snapshots taken at signup and message creation respectively.

Treat uploads and external links as untrusted. File type and size limits do not scan content. Monitor storage usage and remove orphaned uploads in the Storage dashboard if a submission fails after upload. Retry failed cleanup to reconcile the request record. Do not delete storage rows with SQL. The default API row limit applies to lists, and chat loads up to the latest 1,000 messages per group. Review quotas, retention and enrollment controls before expanding beyond a small class.

## 8. Route approved emails to chat and estimate print costs

Apply [the class workflow migration](supabase/migrations/20260717_class_workflow.sql) once after the main schema or the Academics upgrade. In Supabase SQL Editor, paste and run the whole migration. Redeploy ingest-email after applying it so scheduled Gmail retries can use the message-ID uniqueness constraint.

In **Admin → Review & Confirm**, tag the email with its subject and track. Choose the target under **Post to chat on approval**, then approve. The chat shows the reviewed title and expandable email text. Both follow the notice's access rules. Open Notices for PDFs. Leave the chat unselected to publish without a chat announcement.

Print pricing uses NPR 10 per started block of three pages across all copies. For instance, 3 pages × 1 copy is NPR 10 and 4 pages × 1 copy is NPR 20. The browser reads PDF page counts and treats images as one page. The database computes the quote from that count and copies. Existing requests retain a blank price. Payment confirmation is manual.

Use **Enable notifications** in your profile to opt in on each device. Browser notifications supplement Realtime while a Saathi tab remains open. On iOS, add Saathi to the Home Screen and open it from there for supported web notifications. Delivery when Saathi is closed requires a push backend.

## 9. Schedule the Gmail bridge

Use the Apps Script project running under the Gmail account that receives the mail. Verify that one safe email labeled Saathi reaches Review & Confirm when you run syncSaathiEmails manually. Then select the clock icon (**Triggers**) and add a trigger with function **syncSaathiEmails**, event source **Time-driven**, type **Minutes timer**, and interval **Every 5 minutes**. Authorize with the receiving account. Keep one trigger for this function. Both the teacher allowlist and manual Saathi label use that schedule.


## 10. School boards and payment receipts

After the class workflow migration, run [20260718_school.sql](supabase/migrations/20260718_school.sql) once in the Supabase SQL Editor and reload. The frontend checks for the new columns before showing the two school boards and payment methods.

- Admins publish and edit announcements in SAS EVENTS and VISTAS. Interested toggles a response per announcement. Only admins see the roster.
- The total covers every page including both sides of a duplex print. Shared links show Price pending. Upload a PDF for an immediate quote. Check actual pages against the browser estimate before collecting payment.
- Cash is the default. The eSewa option uses the approved school payment QR from the private school-payments bucket. It becomes available once the image loads and the job has a total.
- Verify receipt in the school's payment records before choosing Confirm payment received. The receipt appears on the request and triggers a Realtime alert for the owner while connected. A static QR cannot verify a transfer. No automatic eSewa merchant callback is configured.

## 11. Print from the admin queue and recover accounts

- Use **Admin → Print queue → Print all** for a stored PDF or image. Opening the print preview moves a pending request to Printing. Check copies, color, page size and duplex in the browser dialog. If you cancel, return the job to Pending. Set Printed after the printer finishes.
- For manual duplex PDFs choose Even pages, reinsert the paper according to the printer's feed direction, then choose Odd pages. Each pass uses ascending page order. For odd-length documents allow an extra blank sheet for the last page. Use Open file if the browser blocks automatic printing. External sharing links use their provider's viewer.
- Enable Supabase email delivery, keep the recovery template's confirmation URL and add the exact deployed root URL (including the trailing slash) to Authentication → URL Configuration → Redirect URLs. For the custom domain use `https://saathi.work.gd/`. Test with a confirmed account. Forgot password and Admin → Users → Send reset email both send the link directly to the registered address.
- Remember me saves the Supabase session in browser storage across restarts. Leaving it unchecked uses tab session storage. Sign out on shared devices.


## 12. Admin printing statements

After the school migration, run [20260719_statements.sql](supabase/migrations/20260719_statements.sql) once in Supabase SQL Editor. Reload and open Admin → Statements. Use School eSewa QR to preview and save the approved PNG (up to 2 MB). Only administrators can replace it. Signed-in students can view it from Print after reopening the form. A static QR requires manual receipt confirmation.

Choose a date range in Nepal time or leave both dates blank for all entries. Add expense records with date, description and amount in NPR. Confirm the details before saving. Use Refresh to pick up changes made in other sessions and Export PDF to download the displayed statement.

The net balance is confirmed cash and eSewa receipts minus expenses. Unpaid jobs use request dates and confirmed jobs use receipt dates. Rejected unpaid jobs are omitted. Jobs without a price are flagged and excluded from money totals. Page counts include copies for included jobs, including pending ones.

## 13. Troubleshoot alerts and password reset

The test notification checks device permission. Real alerts also need an authenticated session and network access. Saathi listens to Realtime and checks recent updates about every 20 seconds while open. Browsers may slow this down in background tabs. Test by using a second account to submit a print request or send a chat message. A closed site still needs a Web Push backend.

For reset links, check your Supabase Authentication URL Configuration. Set Site URL to `https://saathi.work.gd/` and add the exact same URL to Redirect URLs. Request a fresh link from that HTTPS address using an existing account. The built-in Supabase email service can only deliver to project team members. Configure custom SMTP for student accounts and check the Auth logs if email does not arrive.

In Authentication → Email Templates → Reset password, use the standard `{{ .ConfirmationURL }}` link. If an email security scanner automatically consumes one-time links, an alternative is `{{ .RedirectTo }}?type=recovery&token_hash={{ .TokenHash }}`. The latter lets Saathi verify the recovery token when the user opens it.
