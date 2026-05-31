# Codex Pacer

Codex Pacer is a local-first desktop app for understanding Codex usage through quota pace, API-equivalent value, and session-level activity.

## Language

**Menu Bar Popup**:
A compact status surface opened from the system menu bar for quick quota and usage checks. It is a continuous status panel with separated sections, not a collection of dashboard cards.
_Avoid_: Mini dashboard, full dashboard, analytics page

**Dashboard**:
The primary analysis surface for exploring usage over time, subscription value, quota history, conversations, models, and token composition.
_Avoid_: Popup, menu bar panel

**Codex Usage**:
Usage produced by Codex sessions and Codex quota data. Codex Pacer treats Codex as the only usage source, not as one provider among several.
_Avoid_: Provider usage, multi-provider account, Claude usage

**Quota Usage**:
The portion of a Codex quota window that has already been consumed. In the Menu Bar Popup, progress bars use quota usage as the primary visual measure, while remaining quota, reset time, and pace explain what that usage means.
_Avoid_: Remaining quota progress, capacity bar, live quota in Chinese UI copy

**5-Hour Quota Window**:
The short-term Codex quota window used to spot immediate burn-rate risk.
_Avoid_: Session quota

**7-Day Quota Window**:
The weekly Codex quota window used to judge broader pacing risk across several days.
_Avoid_: Weekly account

**API-Equivalent Value**:
An estimate of what the imported Codex token usage would cost under comparable API token pricing. It is a comparative value signal, not an invoice or actual charge.
_Avoid_: Cost, spend, bill, extra usage, API value in Chinese UI copy

**Popup Action**:
A direct command exposed by the Menu Bar Popup for opening the Dashboard, refreshing status, opening Settings, or quitting the app. Quit is a direct menu-style command, not a confirmation flow.
_Avoid_: Add account, status page, about link

**Popup Detail Row**:
An optional secondary line in the Menu Bar Popup for configured supporting metrics. Detail rows are lightweight text rows, not standalone cards.
_Avoid_: Module card, widget, tile

**Popup Quota Chart**:
A compact trend band in the Menu Bar Popup that gives immediate pacing context for quota usage. It supports quick status reading and does not replace the Dashboard's deeper quota analysis.
_Avoid_: Dashboard chart, exploration chart, analytics chart

**No Quota Data**:
A state where Codex Pacer cannot currently read Codex quota information. The Menu Bar Popup keeps its quota sections visible and shows an empty track with explicit no-data copy.
_Avoid_: Hidden quota section, full error card

**Data Freshness**:
How recently the Menu Bar Popup's displayed status was updated. When refresh fails after prior data exists, the popup keeps showing the prior data and marks freshness or refresh failure instead of replacing the panel with an error page.
_Avoid_: Error-first refresh state

## Example Dialogue

Dev: Should the Menu Bar Popup show the full quota chart?

Domain expert: The Menu Bar Popup can show a compact quota trend, but deeper quota history belongs in the Dashboard.
