'use client';

import React, { useEffect, useState } from 'react';
import { ReactFlow, ReactFlowProvider } from '@xyflow/react';
import DeviceNode from '@/components/canvas/nodes/device-node';

export function NodeLivePreview({ manifest }: { manifest: any }) {
  const [debounced, setDebounced] = useState(manifest);
  useEffect(() => { const t = setTimeout(() => setDebounced(manifest), 200); return () => clearTimeout(t); }, [manifest]);
  return (
    <ReactFlowProvider>
      <div className="sticky top-2 h-[calc(100vh-6rem)] min-h-[400px] w-full rounded border bg-muted/30">
        <ReactFlow
          nodes={[
            {
              id: 'n1',
              type: 'device',
              position: { x: 0, y: 0 },
              data: {
                manifestOverride: debounced,
                deviceTypeId: '__preview__',
                label: debounced?.displayName ?? 'Preview',
                adminPreview: true,
              } as any,
              selected: false,
            },
          ]}
          edges={[]}
          nodeTypes={{ device: DeviceNode as any }}
          fitView
          minZoom={0.4}
          maxZoom={2}
          proOptions={{ hideAttribution: true }}
        />
      </div>
    </ReactFlowProvider>
  );
}
