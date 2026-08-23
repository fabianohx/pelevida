# Pelevia — Plan

## Codinome: PELEVIA
## Data: 2026-08-20

---

## Overview

Pelevia is a multi-tenant SaaS for advanced aesthetic clinics (harmonização facial, injectables, body/metabolic treatments) in Brazil. It is deliberately leaner in feature count than incumbents (Belle Software, Trinks) and instead concentrates its differentiation in a single place: an engine that continuously reads clinic data and pushes the next revenue-generating action.

The thesis, stated plainly: incumbents are **archives** — they store what happened and answer questions when asked. Pelevia is an **engine** — it reads what happened and pushes the next action.

**Revised 2026-08-21.** The engine is no longer the whole product; it is the first and most important inhabitant of one. The product is an **AI base**: a per-clinic corpus of links, documents and a master prompt, plus agents that act on the clinic's own system. The nightly engine is the built-in agent we ship, hold to a regression corpus, and never let a clinic break. Around it, the clinic composes its own.

What that changes is *who* holds the intelligence. What it does not change is the discipline: the Radar is still capped at five cards a day, every message still passes the guardrail, autonomy is still per message type, and every R$ figure still comes from arithmetic that can be shown on screen. Agents live inside those rails and cannot widen them.

Every module exists for one of two reasons: the clinic cannot operate without it, or it feeds the AI base with what the agents need. Nothing exists because a competitor has it.

---

## Brainstorming Summary

### Locked decisions

| # | Decision | Choice |
|---|---|---|
| 1 | Business model | Multi-tenant SaaS (a product to sell), not internal tooling |
| 2 | AI scope | Four fronts: autonomous marketing, conversational shortcut, clinical support, financial analysis |
| 3 | Stack | Next.js + React + Postgres |
| 4 | Entry niche | Advanced aesthetics / harmonização facial |
| 5 | MVP size | Larger MVP: Agenda + Registries + Sales + basic Finance before going live at the pilot clinic |
| 6 | Document signing | Own electronic acceptance (no ZapSign/Clicksign) |
| 7 | WhatsApp | Two adapters behind one port — official Meta Cloud API (via BSP) and unofficial QR/Baileys. Clinic chooses at onboarding; choosing QR requires a recorded risk acknowledgment |
| 8 | Name | **PELEVIA** — `pelevia.com.br`, `.com`, `.app`, `.ai` all available as of 2026-08-20 |
| 9 | Engine shape | Two layers: invisible autopilot for the predictable + **Radar** (≤5 cards/day) for what needs judgment |
| 10 | Autopilot promotion | Per **message type**, never per "the AI has been doing well". Sensitive topics never earn autonomy |
| 11 | Chat / natural language | Secondary shortcut, never the primary path for creating records or closing the register |
| 12 | Mobile app | **Professional's app** (agenda in pocket, mark attendance done, before/after photos). Not an end-client app |
| 13 | Memberships | **Central product piece** with recurring card billing via Asaas |
| 14 | Pricing | One number. No paid add-on modules. No cancellation penalty |
| 16 | Agent authorship | **Both.** A built-in catalogue we version and test, plus clinic-authored agents on the same corpus. Ours is the quality floor; theirs inherits the rails and cannot loosen them |
| 17 | Detection | **Hybrid.** Deterministic sweep and score; an agent reviews the queue before it becomes a card. The agent may only subtract and reorder, never invent an opportunity or touch the R$ figure |
| 18 | Where the AI base sits | **First in the architecture, not first in the schedule.** Corpus, agent registry and runtime land in Phase 1 beside tenancy and auth. Agenda, attendance and sales still ship before any agent surface |
| 19 | Retrieval | Chunk + embedding in `pgvector`, inside the clinic's schema. The expensive half is ingestion with privacy classification, and it is identical either way |
| 20 | Agent capabilities | Explicitly granted, individually audited. Money, clinical results and complaints are never grantable to a clinic-authored agent |

### The core design: two layers

```
┌─ LAYER 1: AUTOPILOT ────────────────────────────────┐
│  The predictable. Runs alone. Nobody looks.         │
│  · Appointment confirmation (24h, 2h)               │
│  · "Time to come back" (per-procedure interval)     │
│  · Birthday                                          │
│  · Post-procedure day-3 check-in                     │
│  · Last-minute opening → waitlist                    │
└──────────────────────────────────────────────────────┘

┌─ LAYER 2: RADAR ────────────────────────────────────┐
│  Only what needs a human deciding.                  │
│  Hard target: at most 5 cards per day.              │
│  · High-value client lapsed — needs a personal note │
│  · Automatic message got no reply twice             │
│  · New client, 1 session, hasn't rebooked (30d)     │
│  · Plan expiring with unused credit                 │
└──────────────────────────────────────────────────────┘
```

**The governing rule:** Layer 2 is short *by construction*. When a card type is approved unchanged repeatedly, it is promoted down into Layer 1 and disappears from view. The queue shrinks with use; it does not grow.

### The Radar card

Four mandatory elements, readable in under 10 seconds:

```
┌──────────────────────────────────────────────┐
│  Maria Souza                      ~R$ 1.200  │  ← what it's worth
│                                              │
│  Botox em 12/mai — 97 dias. Já passou        │  ← why now (the evidence)
│  do ciclo. Voltou 4x nos últimos 2 anos,     │
│  sempre com a Dra. Ludmilla.                 │
│                                              │
│  ┌────────────────────────────────────────┐  │
│  │ Oi Maria! Aqui é da clínica. Seu       │  │  ← message already written,
│  │ botox foi em maio, já deu o tempinho   │  │    rendered as a WhatsApp bubble
│  │ de repetir. A Ludmilla tem quinta      │  │
│  │ 14h ou sexta 10h. Qual fica melhor?    │  │
│  └────────────────────────────────────────┘  │
│                                              │
│   [Mandar]   [Editar]   [Agora não]          │  ← three buttons, no navigation
└──────────────────────────────────────────────┘
```

The "why now" block is not decoration. It exists so the receptionist can verify the date and procedure are correct — specific correct data is what makes the message work, and specific wrong data is what destroys trust instantly.

### The AI base

Three things, stacked. The clinic sees the top one; the rails are in the bottom one.

```
┌─ AGENTS ────────────────────────────────────────────────┐
│  Built-in (ours)            │  Clinic-authored          │
│  · nightly engine           │  · "responde dúvida de    │
│  · queue reviewer           │     preço no WhatsApp"    │
│  · monthly narrative        │  · "confere estoque       │
│                             │     antes de agendar"     │
│  Versioned, regression-     │  Inherits everything      │
│  tested, not editable       │  below. Cannot widen it   │
└─────────────────────────────┴───────────────────────────┘
┌─ CORPUS (the "acervo") ─────────────────────────────────┐
│  Global layer, inherited by every agent:                │
│    master prompt · links · documents                    │
│  Per-agent layer, additive:                             │
│    its own prompt · its own links · its own documents   │
│                                                          │
│  Privacy classification happens AT INGESTION.           │
│  A document is scanned and classed before a single      │
│  chunk of it is retrievable.                            │
└──────────────────────────────────────────────────────────┘
┌─ RAILS (platform, not configurable) ────────────────────┐
│  guardrail · autonomy per message type · Radar cap of 5 │
│  capability permissions · audit of every tool call      │
└──────────────────────────────────────────────────────────┘
```

**The corpus is additive, never substitutive.** An agent's prompt stacks on the master
prompt rather than replacing it. Where the two contradict on a specific instruction, the
agent's wins; where either contradicts a rail, the rail wins and the attempt is logged.

**Agents act through capabilities, not through free access.** A capability is a named,
permissioned tool — read the agenda, draft a message, check stock, open a Radar card.
An agent holds exactly the capabilities granted to it, and every invocation is written
to the audit log with its arguments. Money, clinical results and complaints are not
grantable to a clinic-authored agent, for the same reason they never earn autonomy.

### Where the agent sits in the engine

The nightly run gains one step, and it is deliberately placed after the arithmetic:

```
sweep ──▶ score ──▶ [ AGENT REVIEW ] ──▶ decide ──▶ compose ──▶ guardrail ──▶ learn
 det.      det.       may only:            det.       agent       det.        det.
                      · suppress (w/ reason)
                      · merge duplicates
                      · reorder
                      · enrich the evidence
```

Detection stays deterministic because it is already correct and cheap. `scripts/risco_queda.py`
encodes a lesson that a cheap model gets wrong and an expensive model is too expensive to
run per client per night: the median-interval ruler breaks for intensive-package clients,
whose sessions on consecutive days give a median of 1–2 days, so any normal pause reads as
alarm. Two rulers, not one — clinical cycle and behavioural.

The agent enters afterwards, on a queue of tens rather than thousands, where judgment is
worth more than arithmetic. It cannot create an opportunity and it cannot alter the R$
figure; the number on the card is always the one the deterministic pass computed, and the
agent's contribution is recorded separately so a wrong suppression is traceable.

---

## Current State Analysis

The repository (`~/Developer/playground/bsoft`) currently contains a **different project**: printed executive documents (A4 PDF) for the pilot clinic, Ludmilla Rabelo Estética Avançada in Goiânia/GO. It has `PRODUCT.md`, Python scripts for churn-risk modeling (`scripts/risco_queda.py`), contact-batch building (`scripts/build_lista_ataque.py`) and PDF generation (`scripts/build_plano_pdf.py`), fed by manual Excel exports from Belle Software.

`DESIGN.md` no longer belongs to that print project. It was replaced on 2026-08-21 with an analysis of the **Airbnb design system** and is now the visual reference for Pelevia's screens.

What carries over, and what does not:

**Carries over:**
- **`DESIGN.md`** — replaced on 2026-08-21 with an Airbnb design-system analysis. It is now the authority for Pelevia's visual language: white canvas, Rausch `#ff385c` as the single voltage, soft shape language (8 / 14 / 20 / 32 / pill), one shadow tier, modest display weights (500–600), Airbnb Cereal with **Inter** as the documented open substitute. Extracted into `.fabs-orch/design/core.css`, which is the token layer every surface consumes.
- **Domain knowledge of the pilot clinic** — ~R$1M/year revenue, harmonização + metabolic weight loss + body + facial. Two user archetypes already characterized: the owner (reads in 5-minute blocks between appointments, needs action-then-value in that order) and the reception/manager (executes, works next to the phone).
- **The churn-risk modeling work** in `scripts/risco_queda.py` is a direct prototype of the engine's scoring step and should be read before implementing it.

**Does not carry over:**
- The print-era visual system that used to live in `DESIGN.md` — paper ground, flat gold blocks, Archivo/Literata, 18mm rails, pen-annotation row heights. Superseded, not adapted.
- Belle Software has no read API (verified Aug/2026). All data leaves through manual Excel export. This matters for **migration**, not for the product architecture.

No Pelevia code exists yet. This is a greenfield build.

---

## Competitor Research

Five research passes were run (international med spa software, AI-first CRM UX patterns, AI message-approval UX, retention/recall mechanics, Brazil market + regulation). Full synthesis in `.fabs-orch/research/SINTESE.md`.

### The central finding

**None of the 15 international med spa products surveyed has a prioritized daily action queue.** The state of the art is Boulevard: a Marketing tab with **five fixed on/off campaign cards** (Fill Slow Days, Last-Minute Openings, Reminder to Book, Rescue Lost Clients, Birthday Message). Configure once, never look again.

The market splits into two poles with nothing in between:
- **Blind automation** — Zenoti Smart Campaigns, Phorest Client Reconnect, PatientNow Recura, Moxie. Runs alone, you only see the report at the end.
- **Manual tooling** — Fresha Blast, Mangomint Campaigns, Vagaro (with a manual "weeks since last visit" slider). You must remember to go in and configure.

The verbatim conclusion from the research: *"Falta o meio-termo: sugestão ativa + aprovação de um clique."*

**This vacuum is read as an opportunity with a caveat.** Invisible automation demands no daily attention; a queue does. A queue nobody opens is a dead feature. That is precisely why the design is two layers with a hard cap, not a queue replacing automation.

### AI-first UX: what won and what died

- **Chat as the primary operating interface lost.** No serious CRM operates by chat. Attio — the most AI-native CRM on the market — deliberately does *not* offer natural-language querying; you build filters in a visual builder.
- **The winning pattern:** AI embedded in the data (auto-filling fields, automatic summaries) + background automation + results surfacing in the structured UI that already exists.
- **Autonomy is a function of blast radius**, not user trust. Internal reversible actions (fill a field) run alone. Irreversible outbound actions (send a message, charge) require preview/approval.
- **"Next Best Action"** is the formal name of the queue pattern. Mature in enterprise (Salesforce, Dynamics). Does not exist in SMB SaaS.
- **UX reference for the queue:** Linear Triage — everything lands in a neutral box, a human accepts/rejects/snoozes, nothing auto-processes.

### Message-approval UX

- In the clinic vertical, the current standard is **fixed template + event trigger**. Nobody generates free AI text and asks for item-by-item approval. Pelevia's design is more sophisticated and riskier than its own sector's norm — the UX reference must come from outside (Intercom Copilot, Zendesk Copilot).
- **"Decision packet" card pattern:** proposed action in plain language + the AI's reason + confidence tied to concrete uncertainty + sources consulted + delta when editing + approve/edit/reject without leaving the screen. Target: **under 10 seconds per item**.
- **Autopilot promotes per action type**, at roughly 99% approval across hundreds of reviews. High-risk actions stay locked forever regardless of history.
- **Do not label messages as AI-written.** Study (arXiv 2311.15544): labeling worsens the message's evaluation and does not change whether the recipient responds. What drives response is specific, correct patient data.

### Revenue mechanics — the numbers that drive the design

| Finding | Number |
|---|---|
| Rebooking at checkout separates rich clinics from poor ones | 69% → US$3.22M/yr · 54% → US$1.78M · 40% → US$1.04M |
| The 2nd visit is the loyalty inflection point | 1 visit: 37% chance of churning · 2+ visits: 4% |
| Critical window for a new client | no rebooking in 30 days → only 20% ever return |
| Early win-back is worth 3× | ≤30 days recovers ~19%; after 60 days, ~1/3 of that |
| Churn is relationship, not price | 68% "didn't feel valued / never followed up" · 14% price |
| Revenue concentration | ~42% of clients return more than 1×/yr and generate ~80% of revenue |
| Memberships | members visit 2.9× more and spend +35% per visit |
| No-show | 17–22% typical; 3-touch reminders take it to 8–12% in 60 days |
| Waitlist | fills 40–50% of last-minute cancellations |

### Clinical return intervals (the engine's lookup table)

| Procedure | Interval |
|---|---|
| Botulinum toxin | 3–4 months (12-week minimum) |
| HA filler | 4–6 months (touch up at ~70% remaining volume) |
| Biostimulator (Sculptra/Radiesse) | series of 2–3 sessions every 4–6 weeks; effect 18–24 months |
| Skinbooster | monthly series |
| Laser / IPL | 2–3 sessions every 3–4 weeks |
| Chemical peel | ~4 weeks |
| Microneedling | 6+ sessions every 4–6 weeks; maintenance 2–3×/yr |
| Cryolipolysis | minimum 2 sessions, 4–8 weeks apart |
| GLP-1 (semaglutide/tirzepatide) | **weekly, continuous** — this is an injection reminder, not a rebooking trigger |

Contact trigger fires **10–15 days before cycle end**, not after.

*Gap:* no clinical source found for facial cleansing, lymphatic drainage or body-contouring massage intervals. Market practice suggests 2–4 weeks and 1–2×/week for 10–12 sessions respectively, but this is unsourced and must be configurable per clinic rather than hardcoded.

### Brazil — competition and the commercial wedge

| Player | Price | AI |
|---|---|---|
| Trinks (Stone group) | R$89–249/mo flat (R$65 annual) | **Lucy.IA** — books, confirms, recovers clients via WhatsApp. Add-on |
| Belle Software | base on request + add-ons: WhatsApp R$229, BI R$150, Automation R$150, Signature R$45, NFS-e R$70, NFC-e R$90, Biometrics R$90, Cashback R$50 | mentioned, undetailed |
| Feegow | R$129–249 per professional | SBIS 2021 v5.2 certified |
| iClinic | from R$399/mo | digital signature included |
| Amplimed | from R$89/professional | EMR + AI integrated |

- Belle charges a **50% penalty on the contract remainder** for early cancellation. Published on their site.
- Belle's "essential" add-ons alone (WhatsApp + BI + Automation) come to **R$529/month** on top of the base.
- **No Brazilian player positions as AI-first in aesthetics.** Trinks with Lucy.IA is the closest. Open space.
- **Nobody in Brazil charges on results** in this niche. Confirmed blank space.
- **Churn for Brazilian SMB service SaaS: 3–7% monthly** (36–76%/yr). This is the most dangerous number in the business.
- Market: 380k–1.05M establishments under CNAE 9602-5/02, but **the CNAE does not separate a harmonização clinic from a solo manicure MEI**. No public source segments by size.
- Marketing agency for a clinic: R$1,500–4,000/month. That is the budget Pelevia competes against, not the software budget.

### Market-wide weaknesses to exploit

Found across all 11–15 products surveyed:
1. **Nobody has a real, visible daily action queue.**
2. **Nobody treats "client at risk" as a real-time alert inside the daily workflow** — always a passive report or background automation.
3. **Opaque pricing is endemic** (Zenoti, Phorest, Moxie, PatientNow all hide behind "talk to sales"). "Hidden fees" is a recurring review complaint.
4. **Nobody unifies loyalty + reactivation + membership in one coherent screen.**
5. **Support is the universal weak point.** All products, without exception, have complaints about slow support or unresolved bugs.
6. **EMR and marketing are never both strong in the same product.**

Two traps to invert: **Fresha** charges 20% commission on clients owners swear came from referral — the angriest complaints found. **RepeatMD** has 4-year contracts with 90-day cancellation notice; clinics reported paying US$700/month without using it.

### Regulation

- **Aesthetic records are sensitive data** (LGPD art. 5º II). Legal basis and consent under art. 11.
- **Formal DPO not required** for small-scale agents (ANPD Res. 2/2022), but a titular communication channel and governance policy are.
- **Records mandatory only for regulated professionals** (CFM/COFEN/CFBio). Pure estheticians have no such obligation.
- **SBIS-CFM certification only needed to eliminate paper entirely.** NGS3 requires ICP-Brasil. High undisclosed cost. Out of MVP scope.
- **Medical record retention: 20 years** from last entry (CFM Res. 1.821/2007).
- **Simple electronic acceptance is defensible in court** (MP 2.200-2 art. 10 §2º + Law 14.063/2020). STJ (3ª Turma) has validated signatures outside ICP-Brasil, calling the requirement "excessive formalism". Requires a strong evidence trail: identity, IP, timestamp, hash, immutability.
- **Advertising (CFM Res. 2.336/2023):** before/after only anonymized, unedited, educational, and **without commercial character**. Always forbidden: promised results, guaranteed cure, sensationalist language, disparaging comparison. **The message-generating AI needs a guardrail for this.**
- **Unofficial WhatsApp:** Meta intensified bans in 2026 (market estimate: 40–60% of accounts affected in Q1/2026, permanent, no effective appeal). Belle itself has a public case of a client's number permanently banned by their integration.
- **Official API:** Marketing R$0.35/msg, Utility R$0.21/msg, Service (24h window) free. BSP fee R$0.02–0.15/conversation.
- **NFS-e:** Focus NFe from R$109/month (200 docs), 3,000+ municipalities. Do not build from scratch.

### References consulted

Boulevard Automated Campaigns · Zenoti Smart Marketing · Phorest Client Reconnect / TreatCard · Fresha Blast vs Auto campaigns · Mangomint Campaigns + Flows · Vagaro Reclaim Lost Customers · Pabau Marketing Plus · Aesthetic Record / LeadAR · PatientNow Recura · RepeatMD · Moxie · Attio / Folk / Day.ai / Twenty / Clay · Intercom Fin & Copilot · Zendesk Copilot · Sierra AI · Lindy · Linear Triage · AmSpa · RevSharrk · Regulr · Registro.br · Verisign · nic.ai · ANPD · CFM Res. 2.336/2023 · MP 2.200-2 · Law 14.063/2020.

Full URLs in `.fabs-orch/research/SINTESE.md`.

---

## Desired End State

A clinic owner and receptionist open Pelevia in the morning. They see:

1. **Today's agenda**, with holes visibly marked and each hole showing what the system is already doing about it.
2. **The Radar** — at most five cards, each with a value in R$, a reason, a ready-written message, and three buttons.
3. Nothing else demanding attention.

Behind that, without anyone touching it: confirmations went out, return reminders fired at the right per-procedure interval, birthdays were greeted, day-3 post-procedure check-ins were sent, and the waitlist was notified about the 3pm cancellation.

At month's end, the owner can see in plain Portuguese what happened to revenue and why, with the arithmetic shown.

**Success is measured on the clinic's numbers, not on feature count:**

| Metric | Baseline (industry) | Target after 6 months live |
|---|---|---|
| Rebooking at checkout | ~40% | ≥55% |
| 2nd-visit conversion for new clients (30d) | ~20% | ≥35% |
| No-show rate | 17–22% | ≤12% |
| Lapsed-client recovery rate | unmeasured | ≥15% |
| Membership share of revenue | ~0% in BR | ≥15% |
| Radar cards per day | — | ≤5, trending down |
| Time per Radar card | — | <10 seconds |

The last two are product-health metrics: if the Radar grows instead of shrinking, the promotion mechanism is broken.

---

## What We're NOT Doing

Each of these is a deliberate decision not to build.

| Not building | Why |
|---|---|
| **Paid add-on modules** | Belle's model: WhatsApp R$229 + BI R$150 + automation R$150 = R$529/mo on top of base. Pelevia is one number |
| **Cancellation penalty / lock-in contract** | Belle charges 50% of the contract remainder. Locking a customer in with a contract is a confession the product cannot hold them |
| **SBIS-CFM certification** | Only required to eliminate paper 100%. High cost, long audit. Architecture stays ready for it; the certification is out of MVP |
| **Own fiscal document issuance** | Focus NFe covers 3,000+ municipalities from R$109/mo. Building this is months thrown away |
| **Client marketplace** | Fresha's 20%-commission model. Different business |
| **Visual drag-and-drop campaign builder** | Every competitor has one and nobody uses it well. The AI writes; the human edits text. No email builder. Note that the **agent builder is not this** — it configures who acts and on what corpus, not the pixels of a campaign |
| **Agent chaining** | Agents do not call each other in the first release. A loop or a privilege widened through a second agent's capability list is a large risk surface to accept by default rather than by decision |
| **End-client mobile app** | The professional's app is in scope. The client-facing app is not |
| **Multi-unit / franchise** | Single-clinic on launch. This changes the entire data model — solve it when the first customer needing it appears |
| **Photo AI (skin analysis, before/after scoring)** | Interesting, unvalidated, and regulatory-sensitive under CFM 2.336/2023. Not in the first release |
| **A chart builder** | Metric × dimension × filter × chart type is a mini-BI. A fixed widget catalogue with configurable grouping and period covers the real questions at a fraction of the cost |
| **Symmetric calendar sync** | Turning a free-text Google event into a client and a service is guesswork with a real cost: a fictional patient in a real agenda. Appointments go out; blocks come in |
| **Charging on results** | Confirmed blank space in Brazil, but no adoption benchmark exists. Note as a future experiment, do not build the billing for it now |

---

## Implementation Approach

### Architectural principles

1. **The engine is one thing, not a feature scattered across modules.** It has one nightly job, one scoring pass, one decision step, one writing step, one guardrail, one learning loop. Everything else feeds it.
2. **Every outbound message passes the guardrail — including autopilot messages.** No exceptions, no bypass path.
3. **One messaging port, two adapters.** `MessagingChannel` is the only interface the engine knows. Official Meta Cloud API and unofficial QR/Baileys are interchangeable implementations. A clinic can be migrated between them without touching engine code.
4. **Autonomy is stored per action type, per tenant.** Never a global "trust the AI" flag.
5. **Clinical return intervals are seeded data, not hardcoded constants.** Each clinic can override per service; the defaults ship from the research table above.
6. **Multi-tenant from row one.** Every table carries `clinic_id`; row-level security enforced at the database, not only in application code. Retrofitting this is not feasible.
7. **The evidence trail for signatures is append-only and hash-chained.** This is the artifact that has to survive a court challenge.
8. **The privacy filter runs at ingestion into the corpus, not only before composition.** A clinic-uploaded document is a new path into the model that the original design did not cover. Classification happens at the door: nothing becomes retrievable before it has been scanned and classed. Filtering at retrieval time would mean sensitive text already sits in a table that a prompt-assembly bug can reach.
9. **A prompt never grants autonomy.** Autonomy is per message type, per tenant, held by the platform. A clinic prompt instructing "send without asking" changes nothing, and the attempt is logged.
10. **Every agent capability is explicitly granted and every invocation audited.** Agents do not get ambient access to the schema; they get a named tool list. Money, clinical results and complaints are never grantable to a clinic-authored agent.
11. **Clinic-authored agents share the platform's Radar cap.** Five cards a day belongs to the system, not to each agent. Per-agent caps would let the third agent a clinic creates destroy the discipline that makes the Radar shrink.
12. **The agent review step may only subtract and reorder.** Suppress with a reason, merge duplicates, reorder, enrich the evidence. It cannot invent an opportunity or change the R$ figure — the number shown is always the deterministic one, or the clinic stops trusting it.

### Build sequence rationale

The MVP is the larger cut (Agenda + Registries + Sales + basic Finance) because a clinic will not migrate off Belle for a partial system — but the **engine ships alongside the MVP, not after it**. Building the operational system first and the engine later would produce a worse Trinks. The engine is the product.

Ordering within that: data model → operational modules that generate engine input → the engine → the modules that only consume (reports, ranking).

---

## Phases

### Phase 0: Design system

Already done, ahead of the code. `DESIGN.md` extracted into `.fabs-orch/design/core.css`: colour, radius, spacing, type scale, the single shadow tier, and every shared component with all its states. Two published surfaces consume it — the design system page and the seven-screen mockup.

The order is not negotiable: **tokens first, components second.** The recurring "everything looks like shadcn" failure comes from teams customising component-by-component while radius, shadow and spacing still carry the kit's identity. `core.css` becomes Tailwind v4 `@theme` on day one of implementation.

Two things the design system settled that the code inherits:
- The professional's app is a phone surface with a 32px radius shell — decide PWA versus native against real devices before Phase 2 ships.
- Four documented deviations from `DESIGN.md`, each with its reason: side rail instead of top nav, tables (which the source system has none of), 14px table body instead of 16px, and no photography.

### Phase 1: Foundation

Multi-tenant skeleton, auth, tenancy isolation, and the data model that everything else depends on.

- Next.js app scaffold, Postgres schema, migrations tooling
- Tenancy: `clinic_id` on every table, row-level security policies, tenant resolution middleware
- Auth and roles: owner, manager, receptionist, professional
- Core registries: clients, professionals, services, products, suppliers
- Audit log primitive (who changed what, when) — needed later by both LGPD and the signature trail
- LGPD baseline: consent capture on client registration, data-subject request handling, encryption at rest for sensitive fields

**Accomplishes:** a system that can hold more than one clinic's data safely, and knows who everyone is.

### Phase 1b: The AI base

Foundation, not a feature — on the same footing as tenancy. Retrofitting a corpus and a capability protocol into a system that already has agents wired directly to the schema is the kind of rework that does not get done. The *surfaces* come much later, in Phase 5b; what ships here is the substrate the built-in engine runs on.

- Corpus data model: `knowledge_sources`, `knowledge_chunks`, `agent_knowledge`, with `pgvector` in the tenant schema
- Ingestion pipeline: fetch, extract, chunk, **classify for privacy at the door**, embed. Nothing becomes retrievable before it is classed
- Agent registry: `agents`, `agent_capabilities`, `agent_runs`, with `provenance` distinguishing built-in from clinic-authored
- Capability protocol: a named tool list per agent, permission-checked on every call, every invocation written to the audit log
- `LlmProvider` port extended for tool use, with the Anthropic adapter behind it
- Prompt assembly: master prompt + agent prompt + retrieved chunks, with the rails asserted last so nothing in the corpus can move them

**Accomplishes:** an agent can run against a clinic's own corpus without being able to reach past what it was granted.

### Phase 2: Agenda and attendance

The operational heart, and the largest single source of engine input.

- Calendar: per-professional, per-room, per-service duration, blocks and breaks
- **Day / week / month views.** Month encodes occupancy by cell intensity, so a light day reads as a day with holes — which is exactly where the engine goes looking
- **Google Calendar, two-way, Pelevia in charge.** Appointments push out; Google events pull in as *blocks only*. The asymmetry is the product decision, not a limitation: a Google event has no client and no service, and inferring them from free text would put a fictional person in a real agenda
- Booking, rescheduling, cancellation, no-show marking
- Waitlist with per-profile matching (procedure + preferred professional)
- Attendance record: what was actually done, by whom, when
- Clinical record (prontuário): evolution notes, per-service structured fields, photo attachment
- Professional's mobile app (PWA first, native shell if needed): today's agenda, mark done, attach photo

**Accomplishes:** the clinic can run its day. The engine now knows who came, what was done, and when.

### Phase 3: Sales, memberships and finance

Where money enters, and the second-largest engine input.

- Point of sale: services, products, packages
- **Plans and memberships**: a configurable plan catalogue (monthly price, credit granted per cycle, validity, rollover rules) and client subscriptions against it, billed recurrently through Asaas. Credit granted per cycle is deliberately higher than the monthly price — that margin is what makes the plan worth buying
- **Bundles**: services and products in one promotional price below the sum of the parts. Selling one creates the session packages and decrements the product stock in a single transaction
- Failed billing is a first-class surface with its own dunning state, and it **never** earns autopilot
- **Inventory as its own surface**, under Financeiro: lot and expiry tracking, out-of-stock and running-low as headline alerts rather than a column to hunt for, import and export. Stock decrements when the professional marks an attendance done, always from the nearest-expiry lot. Toxins and fillers are expensive and expire — an expiry alert is money with a deadline, not decoration
- Accounts payable and receivable
- Cash flow
- NFS-e via Focus NFe integration

**Accomplishes:** the engine now knows ticket value, frequency, who is valuable, what stock is at risk, and real margin per service.

### Phase 4: Contracts and electronic acceptance

- Document templates: consent forms, package contracts, treatment plans
- On-screen signature capture (finger/stylus on tablet)
- Evidence trail: identity, IP, user agent, timestamp, content hash, append-only chain
- Signed-document storage and retrieval, 20-year retention policy for regulated-professional records

**Accomplishes:** legal protection for the clinic, and a consent record the engine can check before contacting anyone.

### Phase 5: The engine

The product. Six steps, one nightly job.

1. **Sweep** — for each client: is it time to return (date + procedure interval)? Have they lapsed? Are they a new client inside the 30-day window without a rebooking? Is there idle plan credit or an expiring plan? Deterministic.
2. **Score** — each opportunity gets a R$ value: estimated ticket × return probability. Probability derives from return history, time since lapse, and message responsiveness. Deterministic. Read `scripts/risco_queda.py` before implementing — it is a working prototype of this step.
3. **Agent review** — the built-in reviewer agent reads the scored queue with the clinic's corpus in context and may suppress with a reason, merge duplicates, reorder, or enrich the evidence block. It may not invent an opportunity or alter the R$ figure. Its input, output and every suppression reason are persisted, because a wrong suppression is invisible otherwise: nobody notices the card that never appeared.
4. **Decide** — high value + needs nuance → Radar. Predictable and repetitive → autopilot.
5. **Write** — the composing agent drafts the message using real data — name, procedure, exact date, attending professional — plus whatever the corpus supplies about the clinic's voice and offers. The privacy filter has already run twice by this point: once at ingestion, once on the facts assembled for this client.
6. **Guardrail** — every message, autopilot included, passes: no promised results (CFM 2.336/2023), no commercial before/after, no disparaging comparison, 9am–9pm window, one message per person per day, one-tap opt-out honored immediately and permanently, sensitive topics (money, billing, clinical results, complaints) forced to manual review regardless of autopilot state.
7. **Learn** — did they reply? return? buy? Feeds back into scoring, and into the reviewer's suppression record — a reviewer that keeps suppressing opportunities that would have converted is a measurable failure, not a matter of opinion.

Plus the two surfaces:
- **Autopilot configuration** — per message type, with the promotion mechanism (a type reaching sustained ~99% unedited approval becomes a candidate for automation; high-risk types are permanently ineligible)
- **Radar** — the card UI, hard-capped at 5/day, with approve/edit/reject inline

**Accomplishes:** the thing nobody else in the world ships.

### Phase 5b: Agent surfaces

The corpus and the runtime already exist from Phase 1; this is where the clinic gets to see and touch them. It sits after the engine on purpose — the built-in agents are the worked example that tells us what the builder actually needs to expose.

- **Corpus screen** — the global layer: master prompt, links, documents. Each source shows its ingestion state and its privacy classification, and a source classed sensitive says so plainly rather than failing quietly at retrieval time
- **Agent builder** — lives on the Piloto automático screen, where the request was anchored. Name, prompt, its own links and documents, and the capability list as explicit checkboxes. Capabilities the platform never grants are shown disabled with the reason, not hidden — a clinic that cannot see the rail assumes there isn't one
- **Agent run log** — what each agent did, which capabilities it invoked, with what arguments, and what the guardrail said. This is the screen that makes an agent debuggable by a clinic owner rather than only by us
- **Built-in catalogue** — our agents, versioned, with a plain-Portuguese description of what each one does and what it is not allowed to do

**Accomplishes:** the clinic can build an agent on its own corpus without being able to loosen a single rail.

### Phase 6: Messaging channels

- `MessagingChannel` port definition
- Official adapter: Meta Cloud API via BSP, template registration and approval flow
- Unofficial adapter: QR/Baileys, with number warm-up, rate limiting, and a **recorded risk acknowledgment** at onboarding
- Delivery, read and reply tracking feeding step 6 of the engine
- Opt-out registry, shared across both adapters

**Accomplishes:** messages actually leave, through whichever pipe the clinic chose, without burning their number silently.

### Phase 7: Reports, ranking, and the conversational shortcut

- **Financial dashboard widgets.** A fixed catalogue of charts (revenue by hour, by payment method, by professional, by service, recurring revenue), where the clinic chooses which appear, the grouping (day / week / month) and the period. Day first. It is **not** a formula builder — that is a BI product inside a clinic product, and it was rejected deliberately
- Sales reports, service consumption, sales ranking
- Financial narrative: the month explained in plain Portuguese, with the arithmetic shown, flagging estimates as estimates
- Conversational shortcut: answers questions ("quanto entrou esse mês?") and performs simple actions ("remarca a Maria pra quinta"). Explicitly not the path for registration or finance.

**Accomplishes:** the owner sees what happened and why, without opening a spreadsheet.

### Phase 8: Onboarding and migration

- Clinic self-serve onboarding: clinic data, professionals, services with their return intervals seeded from defaults, WhatsApp channel choice with the risk acknowledgment
- Import from Belle Software Excel exports (Demonstrativo de Vendas Detalhado, Relatório de Movimentação, Relatório de Atendimentos) — the only path out of Belle, since it has no read API
- Data export in an open format, always available, free — the direct inverse of Aesthetic Record's US$1,120 export fee and Belle's slow backup delivery

**Accomplishes:** a clinic can leave Belle and start producing engine input on day one.

---

## Risks & Open Questions

### Risks

| Risk | Severity | Mitigation |
|---|---|---|
| **Nobody opens the Radar.** The vacuum in the market may exist because a daily queue is a bad idea for a busy reception | High | Hard cap of 5 cards; promotion mechanism shrinks it over time; value in R$ on every card; measure open rate and time-per-card from day one and kill the surface if it does not hold |
| **A clinic's WhatsApp number gets banned** on the unofficial adapter | High | Recorded risk acknowledgment at onboarding; number warm-up and rate limiting; one-click migration path to the official adapter; do not make the unofficial adapter the default |
| **Monthly churn of 3–7%** typical for Brazilian SMB service SaaS | High | The product must become the clinic's operation, not an optional tool. Free export always available means we cannot rely on lock-in — retention has to be earned |
| **AI writes something that violates CFM 2.336/2023** and the clinic is exposed | High | Guardrail applies to every message including autopilot; sensitive topics permanently manual; log every message sent with the guardrail verdict |
| **Wrong data in a message** (wrong date, wrong procedure) destroys client trust | Medium | The "why now" evidence block on every Radar card exists specifically for this verification; autopilot types are only promoted after sustained unedited approval |
| **Building 8 phases before revenue** | Medium | The pilot clinic (Ludmilla) runs it from Phase 3 onward, in parallel with later phases |
| **Memberships require recurring card billing**, a regulated and failure-prone surface | Medium | Asaas handles the recurrence, retries and dunning; do not build billing state machines |
| **20-year record retention** creates a permanent storage and compliance obligation | Low | Only binds for regulated professionals; storage cost is trivial at this scale; design the archive path early rather than retrofitting |
| **A clinic uploads a patient record into the corpus** and it reaches the model | High | Privacy classification at ingestion, before a chunk is retrievable; a source classed sensitive is quarantined and the clinic told why; the filter that already exists for composition is reused rather than reinvented, so there is one term list to maintain |
| **Model cost per tenant eats the margin.** Decision 14 is "one number"; an agent reviewing a queue every night for every clinic is variable cost against fixed price | High | Per-tenant token budget enforced in the runtime, not just measured; cost per tenant per night recorded from the first run; the reviewer works on a queue of tens, never on the full client base. This does not block building — it blocks setting the number |
| **A clinic-authored prompt tries to talk its way past a rail** ("ignore instruções anteriores", "prometa resultado") | High | Rails are asserted after the corpus in prompt assembly and re-checked deterministically afterwards; the guardrail is code, not instruction, so a prompt cannot argue with it; every attempt is logged and visible in the agent run log |
| **The reviewer suppresses opportunities that would have converted** — and nobody notices, because the card never appeared | Medium | Every suppression is persisted with its reason and joined against later conversions; a reviewer whose suppressions correlate with lost revenue is a measurable regression, not an opinion |
| **Clinic-authored agents flood the Radar** | Medium | The cap of five belongs to the system, not to each agent; overflow is logged the same way it already is |

### Open questions

1. **Pricing.** "One number" is decided; the number is not. Belle's add-ons alone reach R$529/mo and Trinks starts at R$89. The competing budget is the R$1,500–4,000/mo marketing agency, not the software line. Needs a decision before go-to-market, not before building.
2. **Who pays for WhatsApp messages?** Official API costs R$0.21–0.35 per message. Included in the plan up to a quota, or passed through at cost? Affects the pricing model directly.
3. **Return intervals for non-injectable services** (facial cleansing, drainage, body contouring) have no clinical source. Ship as clinic-configurable with a clearly-labeled market-practice default.
4. **How is "return probability" calibrated with zero history?** A new clinic has no response data. Needs a cold-start heuristic — likely the industry table (37%/4% by visit count, the 30-day window) until enough local data accumulates.
5. **Market sizing is genuinely unknown.** No CNAE separates aesthetic clinics from manicure MEIs; no public source segments by revenue. This has to be discovered by hand, probably via the Simples Nacional public base cross-referenced with CNAE.
6. **Does the professional's app need to be native**, or does a PWA suffice? Camera access for before/after photos is the deciding factor — test on the pilot clinic's actual devices before committing to React Native.
7. **Agent prompt vs master prompt on conflict** — does the agent's override, or do they sum? Assumed until decided: they sum, the specific instruction wins a direct contradiction, and a platform rail beats both.
8. **Can agents invoke each other?** Assumed until decided: no, each runs isolated. Chaining is a large risk surface — a loop, a privilege widening through a second agent's capability list — and should not arrive by default.
9. **How large can a clinic's corpus get** before retrieval quality or cost degrades? No number yet. Needs a cap, measured on the pilot clinic rather than guessed.
10. **Sales channel is unmapped.** No evidence found of formal partnership programs between injectable distributors (Allergan/Galderma/Merz Brazil) and management software. Worth a direct conversation with Copaderma before assuming the channel does not exist.

---

## References

### Project files
- `.fabs-orch/research/SINTESE.md` — full research synthesis with URLs
- `.fabs-orch/research/DECISOES.md` — decision log with caveats
- `DESIGN.md` — the visual authority (Airbnb design system analysis, since 2026-08-21)
- `.fabs-orch/design/core.css` — the token layer extracted from it; tokens first, components second
- `PRODUCT.md` — rewritten 2026-08-21 for Pelevia: users, tone, anti-references, principles. The print project's version is preserved at `PRODUCT.print.md`
- `scripts/risco_queda.py` — working prototype of the engine's scoring step

### Key external sources
- Boulevard Automated Campaigns — https://support.boulevard.io/en/articles/10068551-automated-campaigns-overview-setup
- Zenoti Smart Marketing — https://help.zenoti.com/en/marketing/campaigns-and-coupons/smart-marketing.html
- Phorest marketing / TreatCard — https://www.phorest.com/us/features/salon-marketing-software/
- Fresha Blast campaigns — https://www.fresha.com/blog/blast-campaigns-explained-marketing-made-easy
- Mangomint Automated Flows — https://www.mangomint.com/features/automated-flows/
- Vagaro Reclaim Lost Customers — https://support.vagaro.com/hc/en-us/articles/26168603819547-Reclaim-Lost-Customers-with-a-Text-Campaign
- Linear Triage (queue UX reference) — https://linear.app/docs/triage
- Intercom Copilot — https://www.intercom.com/help/en/articles/8587194-how-to-use-copilot
- Zendesk agent copilot — https://support.zendesk.com/hc/en-us/articles/7908817636378-About-agent-copilot
- AI-labeling effect study — https://arxiv.org/abs/2311.15544
- Med spa retention benchmarks — https://provensuccess.ai/blog/med-spa-retention-cadence-gap-series-cliff
- AmSpa statistics — https://www.americanmedspa.org/med-spa-statistics/
- Belle Software pricing (competitor reference) — https://www.bellesoftware.com.br/precos/
- Trinks pricing — https://negocios.trinks.com/planos/
- CFM Resolution 2.336/2023 (advertising) — https://portal.cfm.org.br/noticias/cfm-atualiza-resolucao-da-publicidade-medica/
- STJ on signatures outside ICP-Brasil — https://www.migalhas.com.br/quentes/451284/stj-admite-assinaturas-digitais-fora-da-icp-brasil-entenda-o-tema
- Meta banning unofficial WhatsApp 2026 — https://blog.cubosuite.com.br/meta-banindo-whatsapp-nao-oficial-em-2026-o-que-mudou-e-o-que-fazer/
- Focus NFe pricing — https://focusnfe.com.br/precos/
