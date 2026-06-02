# Research: Visual-Node Edge Connection Compatibility Systems

**Date**: 2026-06-01

## Summary

Survey of 12 mature visual-node editing systems (Rete.js, LiteGraph.js, ComfyUI, Unreal Engine, NodeGraphQt, n8n, Blender Geometry Nodes, Node-RED, Godot VisualShaders, Langflow, Houdini, Drawflow) to understand how each models port-level connection compatibility. The dominant pattern is a **single string-per-port** with equality or case-insensitive matching. Multi-type ports (comma-separated lists, wildcards, provides/accepts sets) are rare but exist. The team's proposed `provides[]`/`accepts[]` tag-based model has no exact precedent in mature systems, but LiteGraph's comma-separated types and NodeGraphQt's accept/reject lists are the closest analogues.

---

## 1. Rete.js — `Socket.isCompatibleWith()` + `Socket.combineWith()` + Pipe Validation

**Repository**: [retejs/rete](https://github.com/retejs/rete)

Rete.js uses a per-instance `Socket` class where each port holds a `Socket` object. Compatibility is decided by the `isCompatibleWith()` instance method. Sockets can be composed hierarchically via `Socket.combineWith()`. Additionally, the editor pipe system can intercept `connectioncreate` events for arbitrary validation.

```javascript
// From retejs.org/docs/guides/validation
class Socket {
  constructor(name, compatible = []) {
    this.name = name;
    this.compatible = compatible;
  }

  isCompatibleWith(socket) {
    return (
      this === socket ||
      this.compatible.includes(socket) ||
      socket.compatible.includes(this)
    );
  }
}

// Hierarchical composition
const NumberSocket = new Socket("NumberValue");
const NumberExtendedSocket = new Socket("ExtendedNumber").combineWith(
  NumberSocket
);
// NumberExtendedSocket now declares it "extends" NumberSocket

// Pipe-based global validation
editor.addPipe((context) => {
  if (context.type === "connectioncreate") {
    const { data, output, input } = context;
    return false; // reject
  }
  return context;
});
```

**Key traits**: Per-instance object comparison (identity-check), hierarchical `combineWith` inheritance, optional pipe filter for side-channel validation.

**Relevance**: The `combineWith` mechanism is a direct implementation of hierarchical subtyping (a port that "is-a" broader type). This maps well onto a `provides`/`accepts` tag model where tags can declare parent tags.

**Source**: [Rete.js Validation Guide](https://retejs.org/docs/guides/validation)

---

## 2. LiteGraph.js — String-based Types with Wildcard and Comma-Separated Lists

**Repository**: [jagenjo/litegraph.js](https://github.com/jagenjo/litegraph.js)

LiteGraph stores slot type as a single string on each port object. The `LiteGraph.isValidConnection()` function handles: empty/wildcard (`"*"`) meaning generic, case-insensitive string equality, and comma-separated multi-type lists with full cross-product matching.

```javascript
// From litegraph.js, lines 684-720
LiteGraph.isValidConnection = function (type_a, type_b) {
  if (type_a == "" || type_a === "*") type_a = 0;
  if (type_b == "" || type_b === "*") type_b = 0;
  if (
    !type_a || // generic output
    !type_b || // generic input
    type_a == type_b || // same type (is valid for triggers)
    (type_a == LiteGraph.EVENT && type_b == LiteGraph.ACTION)
  ) {
    return true;
  }

  type_a = String(type_a).toLowerCase();
  type_b = String(type_b).toLowerCase();

  // For simple single-type nodes
  if (type_a.indexOf(",") == -1 && type_b.indexOf(",") == -1) {
    return type_a == type_b;
  }

  // Cross-product check for multi-type ports
  let supported_types_a = type_a.split(",");
  let supported_types_b = type_b.split(",");
  for (let i = 0; i < supported_types_a.length; ++i) {
    for (let j = 0; j < supported_types_b.length; ++j) {
      if (LiteGraph.isValidConnection(supported_types_a[i], supported_types_b[j])) {
        return true;
      }
    }
  }
  return false;
};

// Port declarations:
node.addInput("myInput", "number");       // single type
node.addOutput("myOutput", "number,vec3"); // accepts both
node.addInput("generic", 0);              // universal
node.addInput("wildcard", "*");           // universal
```

**Key traits**: String type stored on port objects (`input.type` / `output.type`). Empty string = generic/catch-all. Comma-separated = multi-type. Case-insensitive matching. Per-node `onConnectInput` callback for custom rejection.

**Relevance**: Comma-separated multi-type ports are the closest analogue to the `provides: string[]` / `accepts: string[]` model. The `"*"` wildcard is equivalent to `provides: ["*"]`.

**Source**: [LiteGraph.js isValidConnection](https://github.com/jagenjo/litegraph.js/blob/0542a55f5c0de6c6896db1c402497282633274bc/src/litegraph.js#L675-L720)

---

## 3. ComfyUI — Strict String Equality in `INPUT_TYPES()`

**Repository**: [comfyanonymous/ComfyUI](https://github.com/comfyanonymous/ComfyUI)

ComfyUI nodes declare their input types as a dictionary via `INPUT_TYPES()`. Each key is a string terminal type. Only exact string match allows connection.

```python
# From ComfyUI example node
class ExampleNode:
    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "model": ("MODEL",),          # type: "MODEL"
                "clip": ("CLIP",),            # type: "CLIP"
                "conditioning": ("CONDITIONING",),  # type: "CONDITIONING"
                "latent": ("LATENT",),        # type: "LATENT"
                "image": ("IMAGE",),          # type: "IMAGE"
            },
        }

    RETURN_TYPES = ("LATENT", "IMAGE")
    RETURN_NAMES = ("latent", "image")

# Multi-accept port uses list instead of single string:
("UPSCALE_MODEL", {"input_types": ["LATENT", "IMAGE"]})
```

**Key traits**: Type is a bare string. Exact equality enforced. Multi-accept ports use a list-of-strings. No wildcards, no coercion, no hierarchical types.

**Relevance**: Strict single-type-per-port with list-of-strings for multi-accept — this directly mirrors a `provides: ["LATENT"]` / `accepts: ["LATENT", "IMAGE"]` model.

**Source**: [ComfyUI Example Node](https://github.com/comfyanonymous/ComfyUI/blob/master/custom_nodes/example_node.py.example)

---

## 4. Unreal Engine — `FEdGraphPinType` with Category/SubCategory/Object

**Repository**: [EpicGames/UnrealEngine](https://github.com/EpicGames/UnrealEngine) (private)

UE uses `FEdGraphPinType` as the core data structure. `PinCategory` is the primary type (e.g., `"float"`, `"text"`, `"object"`), `PinSubCategory` refines it (e.g., `"object"` + `"actor"`), and `PinSubCategoryObject` points to a `UClass*` for custom object types. `EPinContainerType` handles container types (Single/Array/Set/Map).

```cpp
// From UE 5.7 API docs
struct FEdGraphPinType {
    FName PinCategory;          // e.g., "float", "text", "object", "struct"
    FName PinSubCategory;       // e.g., "actor", "pawn", or "SG_Resource"
    TWeakObjectPtr<UObject> PinSubCategoryObject; // UClass* or UScriptStruct*
    EPinContainerType ContainerType;  // Single, Array, Set, Map
    bool bIsReference = false;
    // ... more flags
};

// Connection validation (simplified from UK2Node)
bool ArePinTypesCompatible(
    const FEdGraphPinType& A,
    const FEdGraphPinType& B,
    const UClass* CallingContext = nullptr
) {
    if (A.PinCategory != B.PinCategory) return false;
    if (A.PinSubCategory != B.PinSubCategory) return false;
    // PinSubCategoryObject check (UClass compatibility)
    // Wildcard category bypasses checks
    return true;
}
```

**Key traits**: Three-tier typing (Category > SubCategory > Object). Container type dimension. Direction handled on `UEdGraphPin` (EGPD_Input/Output). Wildcard `"wildcard"` pin category skips validation.

**Relevance**: The PinCategory/PinSubCategory hierarchy maps directly to the proposed tag model — `PinCategory` is like a top-level `provides` tag, while `PinSubCategory` refines it. The container type is an orthogonal dimension.

**Source**: [UE FEdGraphPinType](https://dev.epicgames.com/documentation/en-us/unreal-engine/API/Runtime/Engine/EdGraph/FEdGraphPinType)

---

## 5. NodeGraphQt — `accept_connection_types` / `reject_connection_types` per Port

**Repository**: [jchanvfx/NodeGraphQt](https://github.com/jchanvfx/NodeGraphQt)

NodeGraphQt stores a string `data_type` on each port. Connection validation uses graph-level accept/reject type lists. Ports can specify which other ports (by node type, port type, port name) they accept or reject connections from. Rejects take priority over accepts.

```python
# From NodeGraphQt source, lines 1225-1256

# Port declares its type
input_port = Port(node, "input_name", port_type="in")
input_port.data_type = "IMAGE"

# Accept/reject declared during node registration
# _TEMP_accept_connection_types = {
#     node_type: {
#         port_type: {
#             port_name: {
#                 accept_ntype: {
#                     accept_ptype: [accept_pname]
#                 }
#             }
#         }
#     }
# }

# During node creation, these are registered on the model:
self._model.add_port_accept_connection_type(
    port_name=pname,
    port_type=ptype,       # "in" / "out"
    node_type=node.type_,
    accept_pname=accept_pname,
    accept_ptype=accept_ptype,
    accept_ntype=accept_ntype
)

# Viewer reads them for live-pipe validation:
self._viewer.accept_connection_types = self._model.accept_connection_types
self._viewer.reject_connection_types = self._model.reject_connection_types

# Serialization (lines 1749-1750):
serial_data['graph']['accept_connection_types'] = json.dumps(
    self.model.accept_connection_types, default=list
)
```

**Key traits**: `data_type` string on port. Accept/reject lists keyed by (node_type, port_type, port_name). Asymmetric (direction matters). Reject overrides accept. No wildcard.

**Relevance**: This is the closest existing implementation to the `provides`/`accepts` tag system. The accept/reject lists define a compatibility matrix between specific ports. The 4-level key structure (node_type → port_type → port_name → accept_ntype → accept_ptype → accept_pname) is more rigid than open-ended tags, but the concept is directly transferable.

**Source**: [NodeGraphQt source](https://github.com/jchanvfx/NodeGraphQt)

---

## 6. n8n — `NodeConnectionTypes` Enum

**Repository**: [n8n-io/n8n](https://github.com/n8n-io/n8n)

n8n uses a TypeScript enum `NodeConnectionTypes` to define connection type categories. The primary types are `"main"` (data flow) and `"ai"` (AI model connections). Each node declares its input/output connection types during registration.

```typescript
// From n8n source
export const enum NodeConnectionTypes {
  Main = 'main',           // Standard data flow
  Ai = 'ai',              // AI/LLM connection
  AiLanguageModel = 'ai_languageModel',
  AiEmbedding = 'ai_embedding',
  AiVectorStore = 'ai_vectorStore',
  AiMemory = 'ai_memory',
  AiTool = 'ai_tool',
  AiCsvLoader = 'ai_csvLoader',
  // ...
}

// Node declaration
class MyNode implements INodeType {
  inputs: [NodeConnectionTypes.Main, NodeConnectionTypes.Ai];
  outputs: [NodeConnectionTypes.Main];

  connections = {
    myInput: { type: NodeConnectionTypes.Ai },
    myOutput: { type: NodeConnectionTypes.Main },
  };
}
```

**Key traits**: Enum-based, not extensible without core changes. Connection validation is `===` on the enum value. Sub-types exist (e.g., `ai_languageModel` under the `ai` umbrella). No wildcards or multi-accept per port.

**Relevance**: Enum with optional sub-typing. The `provides`/`accepts` model is more flexible (open-ended strings vs. fixed enum).

**Source**: [n8n NodeConnectionTypes](https://github.com/n8n-io/n8n/blob/master/packages/workflow/src/Interfaces.ts)

---

## 7. Blender Geometry Nodes — Single `Geometry` Socket with `GeometrySet` Internally

**Repository**: [blender/blender](https://projects.blender.org/blender/blender)

Blender intentionally uses a single `Geometry` socket type for all geometry data. Internally, `GeometrySet` wraps multiple `GeometryComponent` instances (Mesh, PointCloud, Curve, Volume, Instance, GreasePencil). Nodes declare which component types they process via `m_available_geometry_components`; a node that only handles meshes silently ignores other geometry types in the set.

```cpp
// From Blender developer docs — Geometry Socket design rationale

// The single socket type approach:
SocketType("Geometry");  // All geometry types use this

// Internally (implicit, not in port declaration):
// Nodes opt into which components they process:
class SetPointRadiusNode : public LazyFunctionNode {
  GeometryComponentType get_processed_type() const {
    return GeometryComponentType::PointCloud;
  }
};

// The TransformGeometryNode processes ALL types:
GeometrySet transform_geometry_set(const GeometrySet& set) {
  // Iterates all components: mesh, curves, pointcloud, volume, instances
  for (auto* component : set.get_components()) {
    component->transform(matrix);
  }
}
```

**Key traits**: Single geometry socket type avoids the complexity of separate sockets for each geometry type. Nodes silently ignore irrelevant component types. Design choice documented at [blender.org](https://developer.blender.org/docs/features/nodes/geometry_socket/).

**Relevance**: This is an argument _against_ fine-grained port typing — Blender chose the simplicity of a single socket type over the explicitness of separate typed ports. The `provides`/`accepts` model is a middle ground.

**Source**: [Blender Geometry Socket](https://developer.blender.org/docs/features/nodes/geometry_socket/)

---

## 8. Node-RED — No Formal Port Type System

**Repository**: [node-red/node-red](https://github.com/node-red/node-red)

Node-RED has no port-level type checking. Wires are simply arrays of arrays (output wire indices → target node IDs + input indices). Types are per-property (via `typedInput` widget for the property editor), not per-port for wire connections.

```javascript
// Node definition (simplified)
{
  id: "123",
  type: "inject",
  name: "",
  wires: [
    ["456"]  // output port 0 → node "456" input port 0
  ]
}

// Property validation (typedInput) — NOT port type
defaults: {
  payload: {
    value: "",
    validate: RED.validators.typedInput("payloadType")
  }
}
```

**Key traits**: No port type system. Any node can connect to any other node. `typedInput` validates property values (string, number, boolean, JSON, msg/flow/global references), not connection compatibility.

**Relevance**: Illustrates the simplest possible model — no type checking at all. Acceptable when node semantics are simple enough that connection errors are caught at runtime.

**Source**: [Node-RED Creating Nodes](https://nodered.org/docs/creating-nodes/properties)

---

## 9. Godot VisualShaders — 5 Typed Ports with Implicit Coercion

**Repository**: [godotengine/godot](https://github.com/godotengine/godot)

Godot VisualShader nodes have 5 port types (Scalar, Vector, Boolean, Transform, Sampler) with color-coded sockets. Implicit coercions exist: Scalar→Vector expands all components; Vector→Scalar averages components. These coercions are automatic, not configurable.

```cpp
// From Godot docs — VisualShader port types
enum VisualShaderNodePortType {
    PORT_TYPE_SCALAR,    // gray  — single float value
    PORT_TYPE_VECTOR,    // purple — vec2/vec3/vec4
    PORT_TYPE_BOOLEAN,   // green — true/false
    PORT_TYPE_TRANSFORM, // pink — 4x4 matrix
    PORT_TYPE_SAMPLER,   // orange — texture sampler
};

// Coercion rules (built-in, not configurable):
// Scalar → Vector: all components = scalar value
// Vector → Scalar: average of vector components
```

**Key traits**: Finite set of 5 types. Built-in implicit coercion. Color-coded ports. No extensible type system. Custom `VisualShaderNodeCustom` can override port type, but not add new types.

**Relevance**: Demonstrates fixed-type-set with coercion. The `provides`/`accepts` model would need to decide whether to support coercion (e.g., `accepts: ["number"]` auto-accepts `provides: ["integer"]`).

**Source**: [Godot VisualShaders](https://docs.godotengine.org/en/stable/tutorials/shaders/visual_shaders.html)

---

## 10. Langflow — Typed Ports by Color + Type Conversion Component

**Repository**: [langflow-ai/langflow](https://github.com/langflow-ai/langflow)

Langflow components declare input/output types for each port. Ports are color-coded by type (e.g., JSON/data, Message, Text). Connection validation checks type compatibility; a `TypeConvert` component exists to bridge mismatched types.

```python
# From Langflow docs — custom component
class MyComponent(Component):
    display_name = "Example"
    inputs = [
        MessageTextInput(
            name="input_value",
            display_name="Text Input",
            info="Accepts text/Message"
        ),
    ]
    outputs = [
        Output(
            display_name="JSON Output",
            name="json_output",
            method="process_data",
            output_type="JSON"  # declared output type
        ),
    ]

# Data types (from docs.langflow.org/data-types):
# - JSON (formerly Data) — structured key-value pairs
# - Message — text messages
# - Table — tabular data
# - Prompt — prompt template
# - ... more types

# Type conversion is explicit, not automatic:
# TypeConvert component sits between mismatched ports
```

**Key traits**: Output type declared explicitly per output port (via `output_type`). Input type inferred from widget type (`MessageTextInput` → accepts `Message`). Port colors guide the user. Explicit `TypeConvert` node handles cross-type connections.

**Relevance**: Declared `output_type` on each port is closest to the `provides` attribute. The conversion component pattern is notable: instead of implicit coercion, Langflow requires an explicit conversion step, keeping the system predictable.

**Source**: [Langflow Data Types](https://docs.langflow.org/data-types), [Custom Component API](https://docs.langflow.org/components-custom-components)

---

## 11. Houdini — Context-Separated Networks Implicitly Enforce Type

**Repository**: [sidefx/Houdini](https://github.com/sidefx/Houdini) (private)

Houdini separates node networks by context (SOP = geometry, DOP = dynamics, COP = compositing, SHOP = shaders, CHOP = channels, etc.). Within a context, all sockets implicitly pass the same data type (all SOP nodes pass `GU_Detail`, all COP nodes pass `IMAG_Output`). There is no per-port type marking within a context — the type is implied by the network type.

```cpp
// From HDK — network context base classes
class SOP_Node : public OP_Node {
  // All SOP_Node inputs/outputs are implicitly GU_Detail
  virtual OP_ERROR cookInputGroups(OP_Context& context) override;
  // ... no type checking at connection time
};

// Conversely, connecting across contexts requires explicit
// conversion nodes (e.g., SHOP→SOP, COP→SOP)
```

**Key traits**: No per-port types; context-implied types. Cross-context connections require conversion nodes. 10+ network types (SOP, DOP, VOP, CHOP, COP, SHOP, LOP, TOP, OBJ, ROP).

**Relevance**: Demonstrates the "namespace" approach — types are enforced at the network level rather than the port level. The proposed tag system could use tags as namespaces (e.g., `provides: ["geometry/mesh"]` as a hierarchical tag).

**Source**: [Houdini HDK: SOP_Node](https://www.sidefx.com/docs/hdk/class_s_o_p___node.html)

---

## 12. Drawflow — No Type System

**Repository**: [jerosoler/Drawflow](https://github.com/jerosoler/Drawflow)

Drawflow is a minimalist flow library. It has no concept of port types or connection validation. Any output can connect to any input.

```javascript
// Drawflow — nodes are defined with pure HTML templates
const myModule = {
  name: "Example",
  inputs: 1,
  outputs: 1,
  html: "<div>Example Node</div>",
};

// Connections are stored as simple references:
// node_id → [output_index] → [target_node_id, target_input_index]
```

**Key traits**: No type system. Pure structural wiring. Useful as a baseline reference.

**Relevance**: Represents the simplest possible model — useful for contrast with typed systems.

**Source**: [Drawflow README](https://github.com/jerosoler/Drawflow)

---

## Comparison Table

| System | Type Model | Wildcard? | Multi-Type? | Hierarchical? | Custom Validation? | Coercion? |
|--------|-----------|-----------|-------------|---------------|-------------------|-----------|
| **Rete.js** | Per-instance Socket object | No | No (but combineWith) | Yes (combineWith) | Pipe system | No |
| **LiteGraph.js** | Single string | `*` / `0` | Comma-separated | No | `onConnectInput` callback | No |
| **ComfyUI** | Single string | No | List in options | No | Custom nodes | No |
| **Unreal Engine** | PinCategory + SubCategory + Object | `"wildcard"` | Container type | Yes (SubCategory) | Override | Yes (implicit) |
| **NodeGraphQt** | data_type string + accept/reject lists | No | No | No | Viewer checks lists | No |
| **n8n** | Enum value | No | No | Yes (ai > ai_lm) | No | No |
| **Blender GN** | Implicit: all "Geometry" | N/A | N/A | No (GeometrySet internally) | Node opts into components | Internal |
| **Node-RED** | None | N/A | N/A | N/A | N/A | N/A |
| **Godot VShader** | 5 fixed types | No | No | No | Custom VisualShaderNode | Implicit (S→V, V→S) |
| **Langflow** | output_type string + widget type | No | Possibly (TypeConvert) | No | Minimal | Convert node |
| **Houdini** | Context-implied | No | No | No | N/A | Convert node |
| **Drawflow** | None | N/A | N/A | N/A | N/A | N/A |

**Legend**:
- **Wildcard**: Type that matches anything (`*`, `0`, `"wildcard"`)
- **Multi-Type**: Single port that accepts multiple discrete types
- **Hierarchical**: Type system with parent/child relationships
- **Custom Validation**: Side-channel mechanism to reject connections beyond type checking
- **Coercion**: Automatic type conversion on connection

---

## Key Patterns Observed

1. **Single-type-per-port dominates**: 9/12 systems use a single type identifier per port (string, enum, or class instance). Multi-type ports are rare (LiteGraph comma-separated, ComfyUI lists).

2. **Type is a flat string**: Most systems use a simple string as the type identifier. Only Unreal Engine has structured types (Category + SubCategory + Object).

3. **Wildcards are rare**: Only LiteGraph (`"*"`, `0`) and Unreal (`"wildcard"`) have built-in wildcards. Other systems that need multi-accept use explicit lists.

4. **Direction symmetry varies**: Rete.js sockets are symmetric (both input and output use the same class). ComfyUI types are symmetric (same type string on both ends). NodeGraphQt's accept/reject is asymmetric (direction matters). n8n's enums are symmetric but context-specific.

5. **Custom validation is always an option**: Every system except Drawflow/Node-RED provides some escape hatch for custom rejection logic beyond type checking (Rete.js pipes, LiteGraph callbacks, NodeGraphQt viewer checks, Blender component opts).

6. **No mature system uses `provides[]`/`accepts[]` tags**: The closest analogue is LiteGraph's comma-separated types (which define the set of types a port provides) combined with matching logic. NodeGraphQt's accept/reject lists are asymmetrical but achieve similar semantics.

---

## Recommendations for the `provides`/`accepts` Tag Model

1. **Keep it simple**: The dominant pattern across all systems is a flat string identifier with equality matching. The proposed tag model (`provides: string[]`, `accepts: string[]`) is more expressive than most mature systems. Start with intersection-only matching (`provides ∩ accepts ≠ ∅`) — this already covers ComfyUI, LiteGraph, n8n, and most UE scenarios.

2. **Wildcard support**: Add a `"*"` wildcard that appears in both `provides` and `accepts` streams. This matches LiteGraph's `"*"` → `0` pattern. Also support a `"*"` in either array that automatically matches all.

3. **Consider hierarchy over lists**: Rete.js `combineWith()` and n8n's `ai_languageModel` under `ai` show that hierarchical types reduce the need for multi-type lists. If `accepts: ["number"]` should accept `provides: ["integer"]`, implement a parent-tag relationship (e.g., `integer extends number`).

4. **Asymmetric accept lists**: NodeGraphQt's asymmetry (who accepts/rejects what) is useful. The `accepts: string[]` should be on the _input_ port (what the input can consume) and `provides: string[]` on the _output_ port (what the output produces). This mirrors NodeGraphQt's architecture.

5. **Type conversion**: Follow Langflow and Houdini's pattern — provide an explicit conversion node rather than implicit coercion. Implicit coercion (Godot's Scalar→Vector) can lead to confusing behavior.

6. **Avoid accept/reject lists**: NodeGraphQt's separate accept and reject lists are complex and can conflict. The single intersection model (`provides ∩ accepts ≠ ∅`) is simpler and sufficient. If a port needs to reject a specific connection, a custom validation callback handles it.

7. **Direction matters**: Unlike Rete.js's symmetric Socket model, the `provides`/`accepts` distinction makes direction explicit. This is a strength — it matches Unreal's EGPD_Input/EGPD_Output directionality and NodeGraphQt's `port_type` ("in"/"out").
