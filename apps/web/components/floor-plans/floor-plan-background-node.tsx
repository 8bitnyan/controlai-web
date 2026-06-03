'use client';

import React from 'react';
import { type NodeProps } from '@xyflow/react';

export interface FloorPlanBackgroundNodeData {
  imageUrl: string;
  width: number;
  height: number;
  [key: string]: unknown;
}

/**
 * Non-interactive ReactFlow node that renders the floor-plan image inside the
 * flow coordinate space. Positioning it at {x:0, y:0} with the exact image
 * dimensions means device-placement nodes (positioned in the same px-coordinate
 * system via pctToPx) overlay it 1:1 at every pan/zoom level.
 */
const FloorPlanBackgroundNode = React.memo(function FloorPlanBackgroundNode({
  data,
}: NodeProps) {
  const { imageUrl, width, height } = data as FloorPlanBackgroundNodeData;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={imageUrl}
      alt="Floor plan background"
      width={width}
      height={height}
      style={{
        display: 'block',
        width,
        height,
        objectFit: 'fill',
        pointerEvents: 'none',
        userSelect: 'none',
      }}
      draggable={false}
      data-testid="fp-bg-image"
    />
  );
});

export default FloorPlanBackgroundNode;
