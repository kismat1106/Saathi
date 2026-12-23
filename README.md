# Saathi

A static class portal for GitHub Pages. The browser loads Supabase JS v2 from jsDelivr. There is no build command, Node server or package installation.

## 1. Create the backend

1. Create a fresh Free project in the [Supabase dashboard](https://supabase.com/dashboard). Choose a nearby region and keep the database password private.
2. Under Authentication → Providers, enable Email with password signup. Enable new user signups and email confirmation. Configure custom SMTP before inviting classmates. Supabase's built-in mailer restricts recipients and delivery rates.
3. In Authentication → URL Configuration, set the Site URL to `https://kismat1106.github.io/Saathi/`. Add that exact URL and, for local testing, `http://localhost:8000/` to Redirect URLs. Adjust the owner and repository name if using a fork. Keep the trailing slash.
4. Open SQL Editor → New query. Paste all of [supabase/schema.sql](supabase/schema.sql) and run it **once** before creating users. It runs in one transaction and expects a fresh project with the standard Supabase roles, schemas and publication. Existing permissive policies could grant unintended access on a shared project.
5. In Storage, verify that the script created **print-files** with Public disabled, a 10 MiB file limit and allowed MIME types `application/pdf`, `image/jpeg`, `image/png`. Leave the generated policies in place. Do not add public access. In Database → Publications, check that `supabase_realtime` includes messages, notices, print_requests, groups and sections.
6. Check that the Data API is enabled for the public schema. The script grants only the required table and column permissions to API roles.

## 2. Connect the frontend

From the project's Connect panel or Settings → API Keys, copy the project URL and publishable key (or legacy anon public key). Paste them between the empty quotes in [js/config.js](js/config.js), in SUPABASE_URL and SUPABASE_ANON_KEY respectively. Every visitor can read this file. **Never include a secret key, service_role key or database password.**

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

## Operating limits

Signup is open and section selection is self-reported. Email confirmation does not verify class membership. For a private class, restrict registration with a Supabase before-user-created hook or an approved enrollment list before sharing the site. Section names are public for signup. Profile email and sender names are snapshots taken at signup and message creation respectively.

Treat uploads and external links as untrusted. File type and size limits do not scan content. Monitor storage usage and remove orphaned uploads in the Storage dashboard if a submission fails after upload. Retry failed cleanup to reconcile the request record. Do not delete storage rows with SQL. The default API row limit applies to lists, and chat loads up to the latest 1,000 messages per group. Review quotas, retention and enrollment controls before expanding beyond a small class.
