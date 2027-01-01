# Projects page: compact table redesign

Status: saved visual direction for a future implementation. This design has not been applied to the app.

## Direction

Replace the project-card grid with a scannable table. Keep the existing S.C.O.P.E. dark theme and green accent, and keep the page focused on opening and organizing projects.

## Page structure

1. Keep the global navigation at the top. Show a small local-workspace indicator at the right.
2. Use a `Workspace / Projects` breadcrumb, a `Projects` heading, and a short explanatory subtitle.
3. Put `Import project` and the primary `New project` action at the right of the heading.
4. Keep the model-library strip below the heading. Show the model count and downloaded count, and link to `/models`.
5. Put project search, a project filter, a sort control, and the result count above the table.
6. Show one row per project, with columns for project identity, assigned models, assigned directories, and creation date. The row opens the project; keep edit and delete as separate, accessible row actions when implemented.
7. End with a subtle result summary. Avoid adding workflow or task-type labels: projects do not have a task type.

## Row details

- Project identity uses the current initial tile, project name, and created date.
- Assigned models use compact chips. Preserve the support dot and an accessible text label for each model's support status. Wrap long model names or show a `+N more` affordance at narrow widths.
- Directories show the assigned count and use the existing directory icon. A project with none shows `No directories`.
- Keep creation dates readable and consistent with the current project data.
- The trailing open affordance is visual only; the whole row remains the primary project link.

## Responsive behavior

At narrower widths, keep project identity first, allow model chips to wrap, and move directory/date metadata below the name or hide it behind a compact secondary line. Keep search and the primary action available without horizontal page scrolling. Do not shrink text to fit the desktop table.

## Existing behavior to preserve during implementation

- Search projects by name using the existing project search behavior.
- Keep project creation, archive import, and model-library navigation available.
- Keep edit and delete actions and their accessible names.
- Preserve project card information: created date, assigned model names and support status, model count, and directory count.
- Use existing theme tokens and shared project components where practical; do not add workflow types or new project state.

## Visual reference

Open [the standalone mockup](projects-table.html) for the refined table layout and current sample projects.
