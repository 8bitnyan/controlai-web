# Empty States

## Design Recipe: The Dashed-Border Card
For surfaces with zero items (like 0 brokers or 0 sites), use a standard dashed-border container to clearly indicate an "awaiting content" state. This pattern prevents stark white space and guides the user to the next logical action.

### Container Structure
```tsx
<div className="flex flex-col items-center justify-center rounded-lg border border-dashed py-12 px-6 text-center">
  {/* Icon, Headline, Description, CTA */}
</div>
```
- **Icon**: Use a muted lucide icon (e.g., `ServerOff`, `FolderX`, `MapPinOff` at `w-10 h-10 text-muted-foreground/50 mb-4`).
- **Headline**: `text-lg font-semibold tracking-tight text-foreground`
- **Description**: `text-sm text-muted-foreground max-w-sm mb-6`
- **Action**: Primary CTA button (default size).

## Example A: Brokers Empty State (`brokers-client.tsx`)
When a site has 0 brokers:
- **Headline**: "아직 브로커가 없습니다"
- **Description**: "이 현장에서 사용할 MQTT 브로커를 추가하세요"
- **CTA**: `<Button>새 브로커 추가</Button>` (Triggers the broker creation modal)
- **Icon suggestion**: `Server` (or `ServerOff`) from `lucide-react`.

## Example B: Sites Empty State (`projects/[projectId]/page.tsx`)
When a project has 0 sites:
- **Headline**: "아직 현장이 없습니다"
- **Description**: "Add your first 현장 to organize physical deployments" (Bilingual format intentionally recognizes the English context alongside the Korean term).
- **CTA**: `<Button>새 현장</Button>` (Triggers the site creation modal)
- **Icon suggestion**: `MapPin` (or `Building2`) from `lucide-react`.

## Reference
- Decision 8: Broker empty state copy and CTA.
- Decision 9: Site empty state copy and bilingual description.
