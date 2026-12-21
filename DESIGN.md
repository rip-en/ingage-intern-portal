---
name: INGAGE Intern
description: Internal intern hub in the INGAGE family. Dark field, one magenta, Geist.
colors:
  canvas: "oklch(0.11 0.006 320)"
  surface: "oklch(0.15 0.007 320)"
  raised: "oklch(0.19 0.008 320)"
  line: "oklch(1 0 0 / 10%)"
  line-strong: "oklch(1 0 0 / 18%)"
  text: "oklch(0.98 0.003 320)"
  text-secondary: "oklch(0.8 0.008 320)"
  text-muted: "oklch(0.68 0.01 320)"
  primary: "oklch(0.65 0.28 320)"
  primary-fill: "oklch(0.55 0.27 320)"
  primary-fill-hover: "oklch(0.5 0.26 320)"
  primary-text: "oklch(0.78 0.17 320)"
  success: "oklch(0.76 0.17 155)"
  warning: "oklch(0.8 0.15 70)"
  danger: "oklch(0.7 0.19 25)"
  info: "oklch(0.76 0.11 295)"
typography:
  hero:
    fontFamily: "Geist, ui-sans-serif, system-ui, sans-serif"
    fontSize: "clamp(2.25rem, 5vw, 3.5rem)"
    fontWeight: 600
    lineHeight: 1.08
    letterSpacing: "-0.035em"
  headline:
    fontFamily: "Geist, ui-sans-serif, system-ui, sans-serif"
    fontSize: "clamp(1.75rem, 3.2vw, 2.5rem)"
    fontWeight: 600
    lineHeight: 1.08
    letterSpacing: "-0.03em"
  title:
    fontFamily: "Geist, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "-0.015em"
  body:
    fontFamily: "Geist, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 400
    lineHeight: 1.6
  caption:
    fontFamily: "Geist, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "Geist Mono, ui-monospace, monospace"
    fontSize: "0.6875rem"
    fontWeight: 500
    letterSpacing: "0.16em"
rounded:
  xs: "2px"
  sm: "6px"
  md: "8px"
  lg: "10px"
  xl: "12px"
  xxl: "14px"
  pill: "9999px"
spacing:
  sm: "8px"
  md: "16px"
  lg: "24px"
components:
  button-primary:
    backgroundColor: "{colors.primary-fill}"
    textColor: "{colors.text}"
    rounded: "{rounded.lg}"
    height: "44px"
  card:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.lg}"
    padding: "20px"
---

# Design System: INGAGE Intern

## Overview

The intern portal uses the same INGAGE identity as Events (playingage.com) and Connect (Pathfinder): a tinted near-black field, one magenta signal, Geist for reading and Geist Mono for data. It is an Operate surface. Interns and admins work here for stretches of time, so scanability and consistent controls outrank lobby decoration.

**Key Characteristics:**
- Flat tonal layers and hairline borders. No glow, no gradient fills, no gold.
- Magenta marks the primary action, the active nav item, and the page-title lockup.
- Wordmark is the controller mark plus `INGAGE` in text and `Intern` in magenta.
- Page titles carry a 3px magenta bar. Status is a tinted pill plus words.

## Colors

Neutrals lean toward hue 320 so the black belongs to INGAGE. Magenta fill (`oklch(0.55 0.27 320)`) sits behind white text on primary buttons. Status uses mint, tangerine, signal red and lavender as tinted pills.

## Typography

Geist for UI and headings. Geist Mono for EXP, levels, hours, dates and table headers. Headings are semibold and tightly tracked.

## Layout

Sticky 64px header, 72rem content column, page header with lockup bar, then the working view. Cards hold objects; rows hold lists.

## Elevation & Depth

Flat by default. Floating layers (notifications, dialogs, Kola) use `0 12px 32px -8px rgb(0 0 0 / 0.6)` and a strong hairline. The sticky header is canvas at 80% with blur.

## Shapes

10px radius on buttons, inputs, cards and panels. Status pills and the Kola button are full pills. Avatars are circles.

## Components

Primary button: magenta fill, 44px, 10px radius, darkens on hover. Outline/secondary: hairline, hover to magenta text. Active filter chips: magenta outline and magenta text. Nav: 14px links, active item underlined in magenta.

## Do's and Don'ts

- Do keep magenta under 10% of a screen, as the action or the live/active signal.
- Do set comparable numbers in Geist Mono.
- Don't bring back Chakra Petch, Inter, gold EXP, glows, or gradient fills.
