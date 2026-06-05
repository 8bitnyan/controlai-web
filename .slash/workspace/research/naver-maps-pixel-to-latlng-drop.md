# Research: Naver Maps JS SDK v3 — Pixel-to-LatLng Conversion for HTML5 Drag-and-Drop

**Date:** 2026-06-04

## Summary

The Naver Maps JavaScript SDK v3 provides `map.getProjection().fromOffsetToCoord(point)` to convert container-relative pixel offsets to geographic coordinates. There is **no** `fromPageXYToCoord` or `fromContainerPixelToCoord` method. For HTML5 drag-and-drop, you compute the container-relative offset from the `DragEvent`'s `clientX`/`clientY` minus the map element's bounding rect, then pass it to `fromOffsetToCoord`. Native Naver Maps events (`click`, `rightclick`) provide `e.coord` directly, so this conversion is only needed for external DOM events like drag-and-drop.

---

## API Identity & Signature

### The exact method

```typescript
map.getProjection().fromOffsetToCoord(offset: naver.maps.Point): Coord
```

**Arguments:**
- `offset` — a `naver.maps.Point` instance whose `x` and `y` are **CSS-pixel offsets from the top-left corner of the map container DOM element** (not page/viewport coordinates).

**Returns:**
- `Coord` (union of `naver.maps.LatLng | naver.maps.Point`) — in practice a `LatLng` for the standard UTMK_NAVER projection.

### Interface definition

From `DefinitelyTyped` ([source](https://github.com/DefinitelyTyped/DefinitelyTyped/blob/master/types/navermaps/index.d.ts#L92-L100)):

```typescript
interface MapSystemProjection extends KVO {
    fromCoordToOffset(coord: Coord): Point;
    fromCoordToPoint(coord: Coord): Point;
    fromOffsetToCoord(offset: Point): Coord;   // ← this is the one
    fromOffsetToPoint(offset: Point): Point;
    fromPointToCoord(point: Point): Coord;
    fromPointToOffset(point: Point): Point;
    // ...
}
```

Official docs: [naver.maps.MapSystemProjection](https://navermaps.github.io/maps.js.ncp/docs/naver.maps.MapSystemProjection)

### How to get the projection

```typescript
const projection: naver.maps.MapSystemProjection = map.getProjection();
```

From the official tutorial on coordinate systems ([source](https://navermaps.github.io/maps.js.ncp/docs/tutorial-Projection.html)):

> *MapSystemProjection 인스턴스는 Map 객체의 `getProjection` 메서드를 이용해 접근할 수 있습니다.*
> (A MapSystemProjection instance can be accessed using the `getProjection` method of the Map object.)

---

## Coordinate Origin: Container Offset

The official docs define offset coordinates as:

> 화면 좌표(Offset Coordinate)는 NAVER 지도 API v3이 삽입한 **지도 화면의 DOM 컨테이너에서의 오프셋**입니다. 이 좌표는 픽셀 단위의 값을 나타내므로 각종 오버레이를 지도 위에 위치시키는 데 주로 사용합니다.
> (Offset coordinates are offsets in the **DOM container of the map screen** added by the NAVER Maps API v3. These coordinates indicate values in pixels.)

**Source:** [tutorial-Projection.html - "화면 좌표" section](https://navermaps.github.io/maps.js.ncp/docs/tutorial-Projection.html)

This means `(x: 0, y: 0)` is the **top-left corner of the map `<div>`**, and values increase right/down. This is the standard convention.

### There is NO `fromPageXYToCoord` method

Searches across all of GitHub (TypeScript/JavaScript) confirmed zero results for `fromPageXYToCoord` — this method does not exist in the Naver Maps v3 SDK.

---

## Real-World Usage Evidence

The method is widely used in production code from navermaps' own `marker-tools.js` marker clustering library ([source](https://github.com/navermaps/marker-tools.js/blob/master/marker-clustering/src/MarkerClustering.js#L676-L683)):

```javascript
var newMax = proj.fromOffsetToCoord(new naver.maps.Point(max_px_x, max_px_y)),
    newMin = proj.fromOffsetToCoord(new naver.maps.Point(min_px_x, min_px_y));

return new naver.maps.LatLngBounds(newMin, newMax);
```

Also in the [coordinate-to-pixel example](https://navermaps.github.io/maps.js.ncp/docs/tutorial-1-projection-coord-to-pixel.example) (reverse direction):

```javascript
function reduce(bounds, x, y) {
    var sw = bounds.getSW(),
        ne = bounds.getNE(),
        offsetSW = projection.fromCoordToOffset(sw),
        offsetNE = projection.fromCoordToOffset(ne);
    // ... modify offset pixels ...
    return new naver.maps.LatLngBounds(
        projection.fromOffsetToCoord(offsetSW),
        projection.fromOffsetToCoord(offsetNE)
    );
}
```

---

## Gotchas

### 1. Map must be initialized/idle

`getProjection()` returns `null` or may behave unexpectedly if called before the map has finished its first render. Always ensure the map is ready:

```typescript
// Option A: Use 'init' event
naver.maps.Event.once(map, 'init', () => {
    const proj = map.getProjection();
    // safe to use proj.fromOffsetToCoord(...)
});

// Option B: After map construction settles (works in practice)
const map = new naver.maps.Map('map', options);
// setTimeout or next tick — but 'init' is more reliable
```

### 2. `getProjection()` vs `getPrimitiveProjection()`

- `map.getProjection()` → returns `MapSystemProjection` — this is what you want. It handles tile-size scaling internally.
- `map.getPrimitiveProjection()` → returns the raw `Projection` object from the map type. Does NOT have `fromOffsetToCoord`.

From the docs ([source](https://navermaps.github.io/maps.js.ncp/docs/tutorial-Projection.html)):
```
map.getProjection() === map.getMapType().projection; // false
map.getPrimitiveProjection() === map.getMapType().projection; // true
```

### 3. Native Naver Maps events already give you `e.coord`

If the user is clicking/touching the map directly (not via HTML5 DnD), you don't need this conversion at all:

```typescript
naver.maps.Event.addListener(map, 'click', (e: naver.maps.PointerEvent) => {
    // e.coord is already a LatLng — no conversion needed!
    // e.offset is the container-relative Point
    // e.point is the world coordinate Point
    new naver.maps.Marker({ position: e.coord, map });
});
```

From the `PointerEvent` type definition ([source](https://github.com/DefinitelyTyped/DefinitelyTyped/blob/master/types/navermaps/index.d.ts#L254-L260)):

```typescript
interface PointerEvent {
    coord: Coord;       // ← LatLng (what you want)
    point: Point;       // ← world coordinate
    offset: Point;      // ← container-relative pixel offset
    pointerEvent: DOMEvent;
    feature: Feature;
}
```

### 4. Offset values must be integers

`naver.maps.Point` expects numeric x/y values. Fractional pixels from `getBoundingClientRect()` are fine — pass them as-is. The SDK handles rounding internally.

### 5. Projection changes at different zoom levels

The offset-to-coord mapping is zoom-dependent. `fromOffsetToCoord` uses the current zoom level implicitly through the projection object. You do NOT need to pass zoom separately — it's baked into the projection state.

---

## HTML5 Drag-and-Drop Integration Notes

### Core pattern

1. **On `dragover`** on the map container: call `e.preventDefault()` to allow the drop.
2. **On `drop`**: extract `clientX`/`clientY` from the native `DragEvent`.
3. **Compute container offset**: subtract the map element's bounding rect top/left.
4. **Convert** via `fromOffsetToCoord`.
5. **Place marker** at the resulting `LatLng`.

### Event propagation caveat

Naver Maps intercepts native `mouse`/`touch` events for its own pan/zoom handling. However, HTML5 `drag` and `drop` events are not consumed by the SDK and will fire normally on the map container element. `dragover.preventDefault()` is required on every frame to signal the browser that a drop is accepted.

### dataTransfer usage

For DnD, you typically set `e.dataTransfer.dropEffect = 'copy'` in `dragover` and read `e.dataTransfer.getData(...)` in the `drop` handler to identify what was dropped.

---

## Recommended Implementation

```typescript
/**
 * Convert a browser DragEvent (or MouseEvent) over the map container
 * to a Naver Maps LatLng coordinate.
 *
 * @param map - Initialized naver.maps.Map instance
 * @param event - Native DragEvent or MouseEvent with clientX/clientY
 * @returns naver.maps.LatLng at the cursor position
 */
function eventToLatLng(
  map: naver.maps.Map,
  event: { clientX: number; clientY: number }
): naver.maps.LatLng {
  const rect = map.getElement().getBoundingClientRect();
  const offsetX = event.clientX - rect.left;
  const offsetY = event.clientY - rect.top;
  const coord = map.getProjection().fromOffsetToCoord(
    new naver.maps.Point(offsetX, offsetY)
  );
  return coord as naver.maps.LatLng;
}

// ─── Usage with HTML5 Drag-and-Drop ────────────────────────────────────

// On the map container element (or a wrapper):
// <div id="map" onDragOver="..." onDrop="..."> </div>

function onDragOver(e: DragEvent): void {
  e.preventDefault();               // required to allow drop
  e.dataTransfer!.dropEffect = 'copy';
}

function onDrop(e: DragEvent, map: naver.maps.Map): void {
  e.preventDefault();

  const latlng = eventToLatLng(map, e);
  const itemId = e.dataTransfer?.getData('text/plain');

  // Place a marker at the drop location
  const marker = new naver.maps.Marker({
    position: latlng,
    map,
    title: itemId ?? 'Dropped item',
  });

  // Optionally animate
  marker.setAnimation(naver.maps.Animation.BOUNCE);

  console.log(`Item ${itemId} dropped at ${latlng.lat()}, ${latlng.lng()}`);
}

// ─── Full setup (with map init guard) ──────────────────────────────────

class MapDropHandler {
  private map!: naver.maps.Map;
  private ready = false;

  constructor(containerId: string, options: naver.maps.MapOptions) {
    this.map = new naver.maps.Map(containerId, options);
    naver.maps.Event.once(this.map, 'init', () => {
      this.ready = true;
    });
  }

  attachDropListener(): void {
    const el = this.map.getElement();
    el.addEventListener('dragover', (e: DragEvent) => {
      e.preventDefault();
      e.dataTransfer!.dropEffect = 'copy';
    });
    el.addEventListener('drop', (e: DragEvent) => {
      if (!this.ready) return;
      this.onDrop(e);
    });
  }

  private onDrop(e: DragEvent): void {
    e.preventDefault();
    const latlng = this.eventToLatLng(e);
    const data = e.dataTransfer?.getData('text/plain');
    new naver.maps.Marker({ position: latlng, map: this.map, title: data });
  }

  private eventToLatLng(event: { clientX: number; clientY: number }): naver.maps.LatLng {
    const rect = this.map.getElement().getBoundingClientRect();
    return this.map.getProjection().fromOffsetToCoord(
      new naver.maps.Point(
        event.clientX - rect.left,
        event.clientY - rect.top
      )
    ) as naver.maps.LatLng;
  }
}
```

---

## Authoritative Sources

| Source | URL |
|--------|-----|
| MapSystemProjection API docs (Korean) | https://navermaps.github.io/maps.js.ncp/docs/naver.maps.MapSystemProjection |
| Projection & Coordinate System tutorial | https://navermaps.github.io/maps.js.ncp/docs/tutorial-Projection.html |
| Coord-to-pixel example (reverse direction) | https://navermaps.github.io/maps.js.ncp/docs/tutorial-1-projection-coord-to-pixel.example |
| DefinitelyTyped type definitions | https://github.com/DefinitelyTyped/DefinitelyTyped/blob/master/types/navermaps/index.d.ts |
| Official marker-clustering usage (navermaps/marker-tools.js) | https://github.com/navermaps/marker-tools.js/blob/master/marker-clustering/src/MarkerClustering.js#L676-L683 |
| Context7 API docs snippet | https://navermaps.github.io/maps.js.ncp/docs/naver.maps.MapSystemProjection#fromOffsetToCoord-offset |
