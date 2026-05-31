# project-management Specification

## Purpose
TBD - created by archiving change add-recursive-hierarchy-default-broker. Update Purpose after archive.
## Requirements
### Requirement: Bounded Recursive Project Hierarchy

The `Project` model SHALL support self-referencing parent relationships via `parentProjectId`. The resulting tree SHALL be bounded to a maximum depth of 3 (root → child → grandchild). Insert and update operations exceeding this depth or creating cycles SHALL be rejected at the database trigger layer AND surfaced via tRPC procedures with Korean error messages.

#### Scenario: Root project insertion
- **WHEN** a Project is inserted with `parentProjectId = null`
- **THEN** the insertion SHALL succeed and the row SHALL be considered the root of its chain

#### Scenario: Three-level chain succeeds
- **GIVEN** Project A (root) with child B, and B has child C
- **THEN** the database SHALL contain A, B, C in a valid chain of depth 3

#### Scenario: Depth-4 insertion rejected
- **GIVEN** the chain A → B → C exists
- **WHEN** a Project D is inserted with `parentProjectId = C.id`
- **THEN** the trigger SHALL raise `계층 깊이 제한을 초과했습니다 (Project max 3)` AND the tRPC procedure SHALL return `TRPCError({ code: 'BAD_REQUEST' })`

#### Scenario: Cycle insertion rejected
- **GIVEN** chain A → B
- **WHEN** an update sets `A.parentProjectId = B.id`
- **THEN** the trigger SHALL raise `순환 참조는 허용되지 않습니다`

### Requirement: Project Parent Deletion Cascades to SET NULL

When a parent Project is deleted, child projects' `parentProjectId` SHALL be set to NULL (they become roots) rather than cascade-deleted. This SHALL preserve user data when a hierarchical reorganization occurs.

#### Scenario: Parent deletion makes child a root
- **GIVEN** Project P with child C
- **WHEN** P is deleted
- **THEN** C SHALL exist with `parentProjectId = null`

### Requirement: Project Tree Rendering

The project list UI SHALL render projects as a tree, indenting each child one level below its parent. Children SHALL be sorted by `createdAt` ascending within each parent group. Roots SHALL be sorted by `createdAt` ascending as well.

#### Scenario: Three-level tree renders correctly
- **GIVEN** root R, R's children C1 and C2, C1's children G1 and G2
- **WHEN** the project list page renders
- **THEN** the visual order SHALL be: R, then C1 (indented), then G1 (twice-indented), then G2 (twice-indented), then C2 (indented)

### Requirement: Project Sidebar Tree Rendering

The org-level sidebar's Projects section SHALL render the project tree with disclosure chevrons for nodes with children. Sub-projects SHALL be indented under parents.

#### Scenario: Sidebar reflects project hierarchy
- **GIVEN** projects with parent-child relationships
- **WHEN** the org-level sidebar renders the Projects section
- **THEN** the structure SHALL mirror the tree with indentation

