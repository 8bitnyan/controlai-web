# Brokers Tab

## Overview
The Brokers tab replaces the old "Sites" tab in the site detail page, acting as the management surface for MQTT broker instances bound to a site (현장). It occupies slot #5 in the navigation structure (`Canvas | Dashboard | Devices | Gateways | Brokers`).

## Copy & Layout
- **Heading**: `<h1 className="text-2xl font-bold tracking-tight">브로커</h1>`
- **Description**: `<p className="text-muted-foreground text-sm">브로커는 MQTT 메시지 브로커 인스턴스로, 장치 데이터를 수집하고 처리합니다.</p>`

## Primary Actions
- **Button**: `+ 새 브로커`
- **Placement**: Top right of the tab content header, opposite the heading/description.
- **Behavior**: Opens the Broker Creation Modal (see `broker-creation-modal.md`).

## Interaction States
- **Loading**: Show a skeleton table with 3 rows (`animate-pulse bg-muted/50`).
- **Empty State**: Show the dashed-border empty state card (see `empty-states.md`).
- **Success (After Create)**: The modal closes automatically. Invalidate `trpc.broker.list` to refresh the table.
- **Error**: Show inline error in the modal, or a destructive toast if the list fetch fails.

## Reference
- Decision 5: Tab order on site detail page.
- Decision 10: Brokers tab tRPC updates.
- Decision 11: Broker list heading and description.
