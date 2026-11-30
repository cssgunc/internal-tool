# Recruiting demo walkthrough

The Phase 1 application process end to end, on a fresh database, in about 10 minutes.
Everything uses fake people. Emails print to the API terminal (console email driver).

## Setup

1. Open the repo in the devcontainer (Postgres is included).
2. From the repo root:

   ```bash
   bun install
   bun run db:migrate
   bun run db:seed:demo
   bun run dev
   ```

3. Keep the `db:seed:demo` output. It lists the logins (all use the password
   `demo-password-123`) and the interest meeting's check-in link.

| Login                      | Role                                            |
| -------------------------- | ----------------------------------------------- |
| `superuser@demo.cssg.test` | Superuser                                       |
| `exec1@demo.cssg.test`     | Exec (VP of Strategy)                           |
| `exec2@demo.cssg.test`     | Exec (Treasurer)                                |
| `pm@demo.cssg.test`        | Project Manager of **Demo Project** (exec)      |
| `lead@demo.cssg.test`      | Lead Engineer of **Demo Project** (exec)        |
| `pm2@demo.cssg.test`       | Project Manager of **Community Project** (exec) |

Use a private window (or a second browser) for each person, so sessions don't mix.
`bun run db:seed:demo --open-forms` skips step 1's form opening if you're short on time.

## Walkthrough

- [ ] **1. Open applications.** Sign in as the superuser and open **Recruitment** in the
      sidebar. Press **Open now** on the New-Member Application and the Exec Application.
      The stage changes to _Applications open_. Then open **Recruitment → Interest
      meetings** and create a meeting starting now (or use the seeded one).
- [ ] **2. Check in.** In a private window, open the meeting's check-in link (or scan its
      QR code) and check in as a visitor, e.g. `visitor1@example.com`. They're now on the
      Interested list, and the overview's _Interested list_ count goes up.
- [ ] **3. Apply.** Still signed out, open `/apply`. Choose **Both**, fill in every page
      with the same email as step 2, and submit. Then open `/apply/exec` as a second
      visitor (`visitor2@example.com`), pick a position, and submit. Submitting again with
      the same email updates the application instead of adding a second one.
- [ ] **4. Review.** Sign in as `exec1`. Open **Recruitment → Applications**. The exec
      applicant is on the **Exec** tab; the Both applicant is on **Project** and
      **Education**, with the ✓ attended checkmark. Open one, give it a score from 1 to 5
      and a note, and save. Sign in as `exec2`, score the same application, and check that
      both scores show under _All reviews_. **Edit answers** corrects a typo; the change is
      saved to the audit log with the old and new values.
- [ ] **5. Exec round.** On the exec application, move the status through **Interviewed**
      to **Selected**. Sign in as the superuser, open the same application, and use
      **Assign exec position** (e.g. Treasurer has one seat, so pick VP of Outreach). On
      **Recruitment**, press **Exec round done…**. The modal lists the rejection and invite
      counts; confirm. The invite email (with a set-password link) prints in the API
      terminal; opening that link lets the new exec set a password and sign in.
- [ ] **6. Education and project rounds.** As any exec, press **Accept all…** on the
      Applications page's **Education** tab (Both applicants stay in the project pool). Sign
      in as `pm` and open **Recruitment → Project round**: tick the applicant under _Demo
      Project_. Sign in as `pm2` and tick the same applicant under _Community Project_; the
      row is highlighted as _Contested_. After the "draft meeting", use **Assign…** to
      confirm the applicant on Demo Project as a Developer (pick a subrole).
- [ ] **7. Recruiting done.** As the superuser, press **Recruiting done…** on
      **Recruitment**. The modal lists project invites, returner congrats, education
      congrats and rejections with their counts; confirm. The emails print in the API
      terminal, and **Members** shows the new members with their positions for this
      semester. If any email fails, the _Recruiting emails_ card shows it with a **Resend
      failed** button.
- [ ] **8. Close applications.** On **Recruitment**, press **Close now** on both
      applications. `/apply` and `/apply/exec` now say _Applications are closed_.

## Reset

To start over, drop the local database (`docker compose down -v` in `.devcontainer`, or
drop and recreate `internal_tool`), then run the setup steps again.
