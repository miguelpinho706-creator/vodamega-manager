# VodaMega Manager

A responsive React and TypeScript workspace for managing Vodacom Mozambique account access, phone numbers, data-transfer requests and administrative subscriptions.

> **Integration status: DEMO MODE.** This project does not include Vodacom API credentials or an authorized USSD provider. Data balances are shown as unavailable, example activity is labeled as sample data, and transfer requests fail closed without sending anything. Do not treat preview actions as real account changes.

## Requirements

- Node.js 24 or newer
- A Supabase project
- Supabase CLI for applying migrations and deploying Edge Functions

## Run locally

```bash
npm ci
cp .env.example .env.local
# Set the two public Supabase values in .env.local
npm run dev
```

Without Supabase environment variables, the sign-in screen stays in DEMO MODE and offers a local-only dashboard preview. Preview state is in-memory and is never persisted.

## Android preview APK

The Android wrapper uses Capacitor. The `Build Android preview APK` workflow builds an installable debug APK without requiring a local Android SDK, saves it as a GitHub Actions artifact for 30 days and publishes it under [GitHub Releases](https://github.com/miguelpinho706-creator/vodamega-manager/releases). It is not a Play Store release. The transfer screen accepts the recipient number and MB amount, and can copy the recipient for pasting into the USSD menu. It opens the phone dialer with `*162#`; the user must start the call, choose option 7, select the bundle, enter the recipient and confirm manually.

The app's data and price table belongs to each signed-in user and is only a personal reference. It does not configure Vodacom's menu or perform a transfer. In DEMO MODE, price entries are temporary and remain only in the current browser session.

To build locally on a computer with Android SDK 37 and Java 21:

```bash
npm ci
npm run android:sync
cd android
./gradlew assembleDebug
```

The APK is written to `android/app/build/outputs/apk/debug/app-debug.apk`.

## Supabase setup

1. Create a Supabase project and configure email/password authentication. Set the desired email-confirmation behavior in the Supabase Auth settings.
2. Link this project with the Supabase CLI, then apply the database migrations (including the user-owned data-price table):

   ```bash
   supabase link --project-ref YOUR_PROJECT_REF
   supabase db push
   ```

3. Configure the Supabase project URL and **anon/publishable** key as `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in your local environment and deployment platform.
4. Deploy the Edge Functions:

   ```bash
   supabase functions deploy admin-users
   supabase functions deploy vodacom-transfer
   supabase functions deploy vodacom-balance
   ```

   Supabase supplies `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` to Edge Functions. Keep the service-role key exclusively in the server environment; it must never be added to a `VITE_*` variable or committed to this repository. For production, set the Edge Function `APP_ORIGIN` secret to the exact web-app origin, for example `supabase secrets set APP_ORIGIN=https://app.example.com`.
5. Promote a trusted, already-created user to administrator using the Supabase SQL editor. Replace the email with the exact account you created and run this only for a trusted operator:

   ```sql
   update public.profiles
   set role = 'admin',
       expires_at = now() + interval '365 days'
   where id = (select id from auth.users where email = 'trusted-admin@example.com');
   ```

   An administrator still needs an active subscription and must not be blocked. Never place administrator credentials or service-role keys in browser code.

## Security and expiration

- Supabase Row Level Security limits profiles, linked numbers and transaction history to their owner; administrators can read the user-management and activity views.
- Roles, blocks, transfer permission and subscription expiry are changed only by admin-authorized database functions called through the `admin-users` Edge Function. The Edge Function validates the caller's Supabase session and active admin profile before every operation.
- Access checks compare `expires_at` against PostgreSQL `now()` and are enforced in database policies and the transfer Edge Function. A browser countdown is informational only; it is not the authorization boundary.
- Subscription choices are limited server-side to 1, 7, 15, 30, 60, 90 or 365 days. New self-registered accounts have no active access until an administrator assigns it.
- Admin actions and linked-number additions are recorded in `activity_logs`. Do not grant the service-role key to client applications.

## Vodacom integration

`supabase/functions/_shared/vodacom.ts` defines the narrow adapter contract for live balance reads and data transfers through a future official API or authorized USSD provider. Implement and review that adapter only after receiving official integration documentation and credentials. Do not add guessed endpoints or consider a request successful unless the authorized provider returns a verifiable result. The balance and transfer Edge Functions check identity, active access and linked-number ownership; transfers also require explicit transfer permission.

## GitHub

The repository includes a lockfile and GitHub Actions workflows for lint/build checks and publishing the frontend preview to GitHub Pages. After the first Pages workflow succeeds, the demo will be available at `https://miguelpinho706-creator.github.io/vodamega-manager/`. The public page uses preview mode because no Supabase environment variables are set in GitHub; never commit `.env.local` or server credentials.

```bash
npm run lint
npm run build
```
