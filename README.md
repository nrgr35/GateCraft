# Gatecraft

A fixed-grid logic workbench built with plain HTML, CSS, JavaScript, and SVG. It supports toggle inputs, AND, OR, NOT, XOR, LED outputs, editable wires, discrete simulation, JSON import/export, and local autosave. The SR latch and half adder presets give you a quick way to explore signal flow.

## Open the workbench

Open `index.html` in a current browser, or serve this folder with a static file server if local file access is restricted. No build step or external graph library is used. Click a component in the left rail to place it. Drag a component by its top bar to move it on the 24-pixel grid. Click an output pin and then an input pin to wire them. Click a wire to remove it. Select a component and press Delete to remove it and all attached wires. Toggle inputs by clicking their small switch.

Use **Single step** to advance one tick or **Run simulation** to step continuously. The speed control sets the number of ticks per second. Circuits autosave in this browser; use Export circuit and Import JSON to move a board between browsers.

## Simulation model

`stepSimulation()` takes a copy of `wireValues` as `previousWireStates`. It evaluates every node against that same snapshot, saves the resulting outputs in `nextOutputs`, and then builds `nextWireStates` from those outputs. Only after all nodes have been evaluated does it replace `wireValues`. A feedback path therefore advances one discrete tick at a time; no gate recursively calls another gate to ask for its output.

The JSON format is an object with `format`, `version`, `tick`, `nodes`, and `wires`. Nodes store an ID, component type, grid position, toggle state, and current output. Wires store an ID, output pin ID, input pin ID, and current signal value. Import checks component types, node and wire counts, and pin directions before adding connections. IDs generated for new nodes use a monotonic counter that is advanced beyond the highest imported `g<number>` ID.

### Question 1 — two SR latch ticks

The SR latch preset uses `TOGGLE` nodes `S` and `R`, then `OR` and `NOT` pairs to form `Q = NOT(S OR Qbar)` and `Qbar = NOT(R OR Q)`. The preset seeds a valid stored state with `Q = 1` and `Qbar = 0`; both toggles start low. On the first tick, `previousWireStates` gives the upper OR inputs 0 and 0, so its NOT writes 1 to `nextOutputs`. The lower OR sees 0 and 1, so its NOT writes 0. After all gates are evaluated, those outputs are copied into `wireValues`. The next tick sees the same stored pair, so the latch holds. If S is raised, the upper branch writes Q low, and a later tick carries that change through the lower branch to make Qbar high. Returning S low then leaves the pair stable.

Writing wire values while gates are still being evaluated would make later gates in the same loop see a mixture of old and new signals. The result would depend on node iteration order, could race around the feedback path in one tick, and would no longer represent a consistent circuit snapshot. The two maps keep each tick synchronous and bounded.

### Question 2 — deleting gates and importing IDs

`removeNode(id)` deletes the node, then walks the `wires` map and removes each connection whose source or destination belongs to that node. It also removes those wire IDs from `wireValues`, clears the current selection or pending wire if needed, and calls `render()`, so no stale wire remains in memory or on the SVG board.

`loadCircuit()` restores node IDs, then calls `reserveIds()`. That function finds the largest imported `g<number>` suffix and moves `nextNumber` above it. `newId()` also checks the node map before returning an ID, so the next placed component cannot overwrite an imported node.

## Visual check

Choose **SR latch** in the left rail. Raise SET with the input switch, advance several ticks, and lower SET to see the stored output. Repeat with RESET. Choose **Half adder** to inspect XOR sum and AND carry, then export and import the board to check persistence.
