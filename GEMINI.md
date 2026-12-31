# Project Guidelines (`neon-apex`)

## Development & PR Workflow

- **Follow the GitHub Roadmap**: Work sequentially through open milestones and their linked epic/task issues (`v0.6-police` → `v0.7-stabilization-perf` → `v0.8-visual-fidelity` → `v0.9-gameplay-ux` → `v1.0-release-engineering`).
- **Wait for Approval Before Starting a Dev Phase**: Before creating a branch or writing code for a new roadmap phase/milestone, present a brief summary of what will be covered (milestone, epics/tasks, and key deliverables) and wait for the user's approval to proceed.
- **Feature Branches**: Create a descriptive feature branch off `main` (e.g., `feat/<milestone-or-feature>`) for each roadmap deliverable.
- **Auto-Open PRs When Finished**: Once implementation, unit tests (`npm test`), production build (`npm run build`), and browser verification pass, push the branch and open a Pull Request against `main` immediately without asking for confirmation first. Include `Closes #<issue>` lines for every completed epic and task issue in the PR description.
- **Resolve PR Review Threads**: After fixing and replying to PR review comments, automatically resolve the addressed review threads on GitHub via the GraphQL `resolveReviewThread` mutation.
