# System Design Document: [Personal Finance] - Phase 1 (Multi-User Home Expenses)

**Status:** Draft | **Author:** Vijay Rameshkumar | **Last Updated:** 8/12/2026

---

## 1. Overivew & Goals
**Problem Statement:** Manage and maintain the total monthly income of a family, expenses and saving contribution.
**In Scope (Phase 1):** Multi User household workspace, expense tracking, income tracking, saving contribution, recurring bills, monthly budget, daily expenses, short term goals, long term goals.
**Out of Scope(Deferred to Phase 2):** Business / retail shop accounting, bill generation, annual business forecasting.

## 2. Requirement
### Functional Requirement
1. Users (Admin) can create a workspace after the registration
2. Admin can search for the users in the app using their email id or mobile number who already created their account and send the invite to that user. Once the invitation is accepted then the invited user can access the workspace.
3. Admin can give access to the invited user as below
    1. Can view only the income and expenses
    2. Can add the income and expenses
    3. Can add only the expenses
4. Admin can set the monthly category budgets and recurring bill schedules.
5. System sends a scheduled daily spend summary to household members.
6. Admin can opt for some pre build strategies as follow as 
    1. **60/20/20:** 60% - Needs, 20% - Wants, 20% - Savings.
    2. **50/30/20:** 50% - Needs, 30% - Wants, 20% - Savings.
    3. **50/20/20/10** 50% - Needs, 20% - Wants, 20% - Savings, 10% - Debt (Loan Payment)
7. Admin and Members based on the access provided by admin can log, edit and soft delete the expenses,
8. Each expense, income or saving contribution should be mapped to any one category
9. If any sudden expense or income is logged for that month select the other category and description should become mandatory.


### Technical Requirement:
1. User Password should be encrypted
2. All the expenses and income also should be encrypted
3. Proper authentication needs to be followed throughout the application


## 3. Tech Stack:

### Frontend - Web:
1. React + TypeScript
2. HeroUI
3. React Hook Form
4. Zod

### Backend
1. NestJS + Typescript
2. Postgres Database
3. Micro Services

### Mobile
1. React Native
2. React Hook Form


## 4. API Endpoints:
### Personal salary calculator (implemented)

- `POST /salary/calculate`: authenticated FY 2026–27 salary and annual/quarterly
  AIP estimates, including the alternative tax regime. No persistence.
- `GET /salary/preferences`: signed-in user's calculator settings, or null.
- `PUT /salary/preferences`: replace the signed-in user's settings.

Settings are private to the authenticated user and are independent of workspace
membership. A user foreign key cascades deletion; production schema is supplied
in `src/database/salary-preferences.sql`. Responses are not cached. Tax
calculation is authoritative in the backend; the frontend debounces requests,
validates responses, and saves only by explicit action. Actual payslip and
deduction history are not included. See the README for the request contract.

### Existing planned endpoints

1. **/api/auth/register** - Register the  new user into the Personal Finance Audit Application
2. **/api/auth/login** - Login the existing user into the personal finance audit application
3. **/api/auth/logout** - Logout if the user is already logged in into the application.
3. **/api/workspace/create** - Create the new workspace after the user has been registered to the application
4. **/api/workspace/update** - Update the workspace name or details of it
5. **/api/workspace/delete** - Delete the workspace and it's details and transactions along with the members who invited. **Note:** Only the admin of that workspace can delete it.
