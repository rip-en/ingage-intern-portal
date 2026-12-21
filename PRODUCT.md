# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
- **Interns** on INGAGE’s Esports Talent Development Program. They sign in, claim bounties, log tasks, book shifts, clock in and out, and track EXP, levels and grades.
- **Admins and the owner.** They approve access, post bounties, score submitted work, manage departments, sanctions and Intern of the Week.

## Product Purpose
The INGAGE Intern Portal is the internal hub for the intern programme: bounties, logged tasks, the five scoring areas, EXP, levels and grades, shifts, notifications, sanctions, departments and Kola chat. Success is an intern knowing what to do this week, and an admin reviewing work without leaving the portal.

## Positioning
This is an internal INGAGE product, not a public marketing site. It sits beside INGAGE Events (playingage.com) and INGAGE Connect (Pathfinder) and should read as the same organisation.

## Operating Context
- Sibling sites: INGAGE Events and INGAGE Connect. Shared identity: INGAGE wordmark, controller mark, one magenta, Geist.
- Stack: static `index.html`, Clerk sign-in, Supabase or Firestore or local data, optional Kola chat.
- Access: anyone can sign in and request access; an admin approves them.

## Brand Commitments
- Name: INGAGE in product UI.
- Visual family: dark arena field, one magenta, Geist and Geist Mono, flat controls. Confirmed by the request to match playingage and Pathfinder.
- Logo: controller / fist mark already used on the portal.

## Capabilities and Constraints
- Keep every existing portal feature, route-like view, and piece of copy unless a later request changes product behaviour.
- Visual remapping only: look, type, colour, spacing, controls. Do not change game rules, data model or auth.

## Product Principles
1. Task first: an intern should see their work, shifts and EXP without hunting.
2. One accent, used with intent.
3. Same controls and status language as the other INGAGE sites.
4. Scanable operational UI over lobby decoration.

## Accessibility & Inclusion
Target WCAG 2.2 AA: contrast on black, visible focus rings, reduced-motion support, 44px form fields.
