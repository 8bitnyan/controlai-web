# Broker Creation Modal

## Overview
A `shadcn/ui` Dialog used to create or edit a broker. It houses the `<BrokerForm />` and matches the pattern of the Site Creation modal on the project detail page.

## Anatomy
- **Trigger**: `<Button>새 브로커</Button>` (or similar) from the Brokers tab empty state or header.
- **Size**: Default `sm`/`md` width (e.g., `sm:max-w-[425px]`).
- **Header (`DialogHeader`)**: 
  - **Title**: "새 브로커 추가"
  - **Description**: "현장에 새 MQTT 브로커를 프로비저닝합니다."
- **Body (`DialogContent` slot)**: Contains the `<BrokerForm />` component.
  - Form Fields: Uses Korean labels per Decision 4 ("브로커 이름", "종류", "수집 방향").
- **Footer (`DialogFooter`)**: 
  - Left/Secondary: Cancel Button (`variant="outline"`)
  - Right/Primary: Submit Button ("브로커 추가")

## Interaction
- **Success Behavior**: On form submission and successful API response, the modal closes automatically. The underlying list invalidates to show the new broker.
- **Error Display**: Form errors (validation) appear inline below fields. Server errors appear as a destructive message block above or inside the form.
- **Loading State**: The primary button shows a spinner and becomes disabled (`disabled={isSubmitting}`) while the mutation is inflight.

## Reference
- Decision 7: Broker creation via modal dialog.
