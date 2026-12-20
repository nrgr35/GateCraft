(() => {
  const WIDTH = 1200;
  const HEIGHT = 700;
  const GRID = 24;
  const STORAGE_KEY = 'gatecraft-circuit-v1';
  const definitions = {
    TOGGLE: { label: 'INPUT', symbol: '↯', inputs: 0, outputs: 1, width: 118 },
    AND: { label: 'AND', symbol: '&', inputs: 2, outputs: 1, width: 118 },
    OR: { label: 'OR', symbol: '≥1', inputs: 2, outputs: 1, width: 118 },
    NOT: { label: 'NOT', symbol: '¬', inputs: 1, outputs: 1, width: 118 },
    XOR: { label: 'XOR', symbol: '⊕', inputs: 2, outputs: 1, width: 118 },
    LED: { label: 'LED', symbol: '◉', inputs: 1, outputs: 0, width: 118 }
  };
  const board = document.querySelector('#board');
  const nodeLayer = document.querySelector('#nodes');
  const wireLayer = document.querySelector('#wires');
  const previewLayer = document.querySelector('#wire-preview');
  const wireHelp = document.querySelector('#wire-help');
  const emptyHint = document.querySelector('#empty-hint');
  const nodes = new Map();
  const wires = new Map();
  const wireValues = new Map();
  let nextNumber = 1;
  let tick = 0;
  let running = false;
  let timer = null;
  let selectedNode = null;
  let pendingOutput = null;
  let drag = null;
  let saveTimer = null;

  const ui = {
    message: document.querySelector('#message'),
    count: document.querySelector('#component-count'),
    delete: document.querySelector('#delete-button'),
    play: document.querySelector('#play-button'),
    simState: document.querySelector('#sim-state'),
    tick: document.querySelector('#tick-count'),
    speed: document.querySelector('#speed'),
    speedLabel: document.querySelector('#speed-label'),
    saveState: document.querySelector('#save-state')
  };

  function newId() {
    let id;
    do { id = `g${nextNumber++}`; } while (nodes.has(id));
    return id;
  }

  function reserveIds() {
    const suffixes = [...nodes.keys()].map(id => Number(id.match(/^g(\d+)$/)?.[1] || 0));
    nextNumber = Math.max(nextNumber, ...suffixes.map(number => number + 1), 1);
  }

  function snap(value) { return Math.round(value / GRID) * GRID; }

  function addNode(type, x, y, state = 0, id = newId()) {
    if (!definitions[type]) throw new Error(`Unknown component type: ${type}`);
    if (nodes.has(id)) id = newId();
    const node = { id, type, x: snap(x), y: snap(y), state: state ? 1 : 0, output: 0 };
    nodes.set(node.id, node);
    reserveIds();
    return node;
  }

  function pinId(nodeId, direction, index = 0) { return `${nodeId}:${direction}:${index}`; }
  function getNodePin(pin) {
    const match = pin.match(/^(.*):(in|out):(\d+)$/);
    if (!match) return null;
    const node = nodes.get(match[1]);
    return node ? { node, direction: match[2], index: Number(match[3]) } : null;
  }

  function portPoint(node, direction, index) {
    const def = definitions[node.type];
    const count = direction === 'in' ? def.inputs : def.outputs;
    const spacing = 23;
    const firstY = node.y + 47 - ((count - 1) * spacing) / 2;
    return { x: node.x + (direction === 'out' ? def.width : 0), y: firstY + index * spacing };
  }

  function signalAtInput(id, previousWireStates) {
    const wire = [...wires.values()].find(item => item.to === id);
    return wire ? (previousWireStates.get(wire.id) || 0) : 0;
  }

  function evaluate(type, inputs, state) {
    if (type === 'TOGGLE') return state ? 1 : 0;
    if (type === 'LED') return inputs[0] || 0;
    if (type === 'NOT') return inputs[0] ? 0 : 1;
    if (type === 'AND') return inputs.every(Boolean) ? 1 : 0;
    if (type === 'OR') return inputs.some(Boolean) ? 1 : 0;
    if (type === 'XOR') return inputs.filter(Boolean).length % 2;
    return 0;
  }

  function stepSimulation() {
    const previousWireStates = new Map(wireValues);
    const nextOutputs = new Map();
    for (const node of nodes.values()) {
      const def = definitions[node.type];
      const inputs = Array.from({ length: def.inputs }, (_, index) => signalAtInput(pinId(node.id, 'in', index), previousWireStates));
      nextOutputs.set(node.id, evaluate(node.type, inputs, node.state));
    }
    const nextWireStates = new Map();
    for (const wire of wires.values()) {
      const source = getNodePin(wire.from);
      nextWireStates.set(wire.id, source ? (nextOutputs.get(source.node.id) || 0) : 0);
    }
    for (const [id, output] of nextOutputs) nodes.get(id).output = output;
    wireValues.clear();
    for (const [id, value] of nextWireStates) wireValues.set(id, value);
    tick++;
    ui.tick.textContent = String(tick).padStart(4, '0');
    render();
    queueSave();
  }

  function clearGraph() {
    nodes.clear();
    wires.clear();
    wireValues.clear();
    selectedNode = null;
    pendingOutput = null;
    tick = 0;
    ui.tick.textContent = '0000';
    render();
    queueSave();
  }

  function removeNode(id) {
    if (!nodes.has(id)) return;
    nodes.delete(id);
    for (const [wireId, wire] of wires) {
      const from = getNodePin(wire.from);
      const to = getNodePin(wire.to);
      if (!from || !to || from.node.id === id || to.node.id === id) {
        wires.delete(wireId);
        wireValues.delete(wireId);
      }
    }
    if (selectedNode === id) selectedNode = null;
    if (pendingOutput?.startsWith(`${id}:`)) cancelWire();
    render();
    queueSave();
    setMessage('Component and connected wires removed.');
  }

  function addWire(from, to) {
    const source = getNodePin(from);
    const target = getNodePin(to);
    if (!source || !target || source.direction !== 'out' || target.direction !== 'in') return false;
    if (source.node.id === target.node.id) {
      setMessage('Connect this output to a different component.');
      return false;
    }
    for (const [id, wire] of wires) if (wire.to === to) { wires.delete(id); wireValues.delete(id); }
    const id = `w-${crypto.randomUUID().slice(0, 8)}`;
    wires.set(id, { id, from, to });
    wireValues.set(id, 0);
    render();
    queueSave();
    setMessage('Wire connected. Use single-step to advance the circuit.');
    return true;
  }

  function removeWire(id) {
    if (!wires.delete(id)) return;
    wireValues.delete(id);
    render();
    queueSave();
    setMessage('Wire removed.');
  }

  function esc(value) { return String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]); }

  function makePath(from, to) {
    const bend = Math.max(42, Math.abs(to.x - from.x) * .48);
    return `M ${from.x} ${from.y} C ${from.x + bend} ${from.y}, ${to.x - bend} ${to.y}, ${to.x} ${to.y}`;
  }

  function renderWire(wire) {
    const source = getNodePin(wire.from);
    const target = getNodePin(wire.to);
    if (!source || !target) return '';
    const a = portPoint(source.node, 'out', source.index);
    const b = portPoint(target.node, 'in', target.index);
    const value = wireValues.get(wire.id) || 0;
    const path = makePath(a, b);
    const middleX = (a.x + b.x) / 2;
    const middleY = (a.y + b.y) / 2;
    return `<g class="wire-group"><path class="wire ${value ? 'high' : ''}" data-wire="${esc(wire.id)}" d="${path}"/><text class="wire-label" x="${middleX}" y="${middleY - 6}">${value}</text></g>`;
  }

  function renderNode(node) {
    const def = definitions[node.type];
    const height = 76;
    const selected = node.id === selectedNode ? ' selected' : '';
    const inputPins = Array.from({ length: def.inputs }, (_, index) => {
      const point = portPoint(node, 'in', index);
      const wire = [...wires.values()].find(item => item.to === pinId(node.id, 'in', index));
      const value = wire ? wireValues.get(wire.id) || 0 : 0;
      const label = def.inputs > 1 ? String.fromCharCode(65 + index) : 'IN';
      return `<circle class="pin ${value ? 'high' : 'low'}" data-pin="${pinId(node.id, 'in', index)}" data-direction="in" cx="${point.x}" cy="${point.y}" r="5"/><text class="pin-label" x="${point.x + 10}" y="${point.y + 3}">${label}</text><text class="pin-number" x="${point.x + 23}" y="${point.y + 3}">${value}</text>`;
    }).join('');
    const outputPins = Array.from({ length: def.outputs }, (_, index) => {
      const point = portPoint(node, 'out', index);
      const value = node.type === 'TOGGLE' ? node.state : node.output;
      const label = node.type === 'TOGGLE' ? 'OUT' : 'Q';
      return `<circle class="pin ${value ? 'high' : 'low'}" data-pin="${pinId(node.id, 'out', index)}" data-direction="out" cx="${point.x}" cy="${point.y}" r="5"/><text class="pin-label" text-anchor="end" x="${point.x - 10}" y="${point.y + 3}">${label}</text><text class="pin-number" text-anchor="end" x="${point.x - 23}" y="${point.y + 3}">${value}</text>`;
    }).join('');
    const toggle = node.type === 'TOGGLE' ? `<rect class="gate-toggle ${node.state ? 'high' : ''}" x="${node.x + 75}" y="${node.y + 35}" width="24" height="12" rx="6"/><circle cx="${node.x + (node.state ? 92 : 82)}" cy="${node.y + 41}" r="4" fill="${node.state ? '#26311c' : '#8c9682'}"/>` : '';
    const led = node.type === 'LED' ? `<circle class="led-ring ${node.output ? 'high' : ''}" cx="${node.x + 91}" cy="${node.y + 42}" r="10"/><text class="pin-number" text-anchor="middle" x="${node.x + 91}" y="${node.y + 45}">${node.output}</text>` : '';
    return `<g class="gate${selected}" data-node="${esc(node.id)}"><rect class="gate-body" x="${node.x}" y="${node.y}" width="${def.width}" height="${height}" rx="4"/><rect class="gate-head" x="${node.x + 1}" y="${node.y + 1}" width="${def.width - 2}" height="24" rx="3"/><text class="gate-mark" x="${node.x + 10}" y="${node.y + 18}">${def.symbol}</text><text class="gate-title" x="${node.x + 33}" y="${node.y + 16}">${def.label}</text><text class="gate-subtitle" x="${node.x + 10}" y="${node.y + 65}">${node.id.toUpperCase()}</text>${toggle}${led}${inputPins}${outputPins}</g>`;
  }

  function render() {
    wireLayer.innerHTML = [...wires.values()].map(renderWire).join('');
    nodeLayer.innerHTML = [...nodes.values()].map(renderNode).join('');
    emptyHint.classList.toggle('hidden', nodes.size > 0);
    ui.count.textContent = `${nodes.size} component${nodes.size === 1 ? '' : 's'}`;
    ui.delete.disabled = !selectedNode;
    if (pendingOutput) {
      const pointInfo = getNodePin(pendingOutput);
      const point = pointInfo && portPoint(pointInfo.node, 'out', pointInfo.index);
      if (point && drag?.pointer) {
        previewLayer.innerHTML = `<path class="wire high" d="${makePath(point, drag.pointer)}"/>`;
      }
    } else previewLayer.replaceChildren();
  }

  function setMessage(message) { ui.message.textContent = message; }

  function cancelWire() {
    pendingOutput = null;
    drag = null;
    wireHelp.classList.remove('visible');
    previewLayer.replaceChildren();
  }

  function pointFromEvent(event) {
    const rect = board.getBoundingClientRect();
    return { x: (event.clientX - rect.left) * WIDTH / rect.width, y: (event.clientY - rect.top) * HEIGHT / rect.height };
  }

  function placeComponent(type) {
    const offset = (nodes.size % 8) * GRID;
    const node = addNode(type, 420 + offset, 240 + offset);
    selectedNode = node.id;
    render();
    queueSave();
    setMessage(`${definitions[type].label} added to the board.`);
  }

  function setRunning(value) {
    running = value;
    if (timer) clearInterval(timer);
    timer = null;
    if (running) timer = setInterval(stepSimulation, 1000 / Number(ui.speed.value));
    ui.play.innerHTML = running ? '<span>Ⅱ</span> Pause simulation' : '<span>▶</span> Run simulation';
    ui.simState.innerHTML = running ? '<i class="active"></i> RUNNING' : '<i></i> PAUSED';
  }

  function queueSave() {
    ui.saveState.textContent = 'SAVING…';
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(serialize()));
        ui.saveState.textContent = 'ALL CHANGES SAVED';
      } catch {
        ui.saveState.textContent = 'LOCAL SAVE UNAVAILABLE';
      }
    }, 180);
  }

  function serialize() {
    return { format: 'gatecraft-circuit', version: 1, tick, nodes: [...nodes.values()].map(node => ({ id: node.id, type: node.type, x: node.x, y: node.y, state: node.state, output: node.output })), wires: [...wires.values()].map(wire => ({ id: wire.id, from: wire.from, to: wire.to, value: wireValues.get(wire.id) || 0 })) };
  }

  function loadCircuit(data) {
    if (!data || !Array.isArray(data.nodes) || !Array.isArray(data.wires)) throw new Error('This file does not contain a Gatecraft circuit.');
    const validNodes = data.nodes.filter(item => item && definitions[item.type] && typeof item.id === 'string');
    if (validNodes.length !== data.nodes.length || data.nodes.length > 500 || data.wires.length > 2000) throw new Error('The circuit has unsupported components or is too large.');
    setRunning(false);
    clearGraph();
    const remap = new Map();
    for (const item of validNodes) {
      const id = nodes.has(item.id) ? newId() : item.id;
      remap.set(item.id, id);
      addNode(item.type, Number(item.x) || 0, Number(item.y) || 0, item.state, id);
      const node = nodes.get(id);
      node.output = item.output ? 1 : 0;
    }
    reserveIds();
    const seenDestinations = new Set();
    for (const item of data.wires) {
      if (!item || typeof item.from !== 'string' || typeof item.to !== 'string') continue;
      const fromParts = item.from.match(/^(.*):(out):(\d+)$/);
      const toParts = item.to.match(/^(.*):(in):(\d+)$/);
      if (!fromParts || !toParts || !remap.has(fromParts[1]) || !remap.has(toParts[1])) continue;
      const from = `${remap.get(fromParts[1])}:out:${fromParts[3]}`;
      const to = `${remap.get(toParts[1])}:in:${toParts[3]}`;
      const source = getNodePin(from);
      const target = getNodePin(to);
      if (!source || !target || source.index >= definitions[source.node.type].outputs || target.index >= definitions[target.node.type].inputs || seenDestinations.has(to)) continue;
      const id = `w-${crypto.randomUUID().slice(0, 8)}`;
      wires.set(id, { id, from, to });
      wireValues.set(id, item.value ? 1 : 0);
      seenDestinations.add(to);
    }
    tick = Number.isInteger(data.tick) && data.tick >= 0 ? data.tick : 0;
    ui.tick.textContent = String(tick).padStart(4, '0');
    selectedNode = null;
    pendingOutput = null;
    render();
    queueSave();
  }

  function loadPreset(name) {
    setRunning(false);
    clearGraph();
    tick = 0;
    if (name === 'latch') {
      const s = addNode('TOGGLE', 120, 250);
      const r = addNode('TOGGLE', 120, 394);
      const orQbar = addNode('OR', 390, 250);
      const notQ = addNode('NOT', 590, 250);
      const orQ = addNode('OR', 390, 394);
      const notQbar = addNode('NOT', 590, 394);
      const ledQ = addNode('LED', 842, 250);
      const ledQbar = addNode('LED', 842, 394);
      const connections = [
        [s, 0, orQbar, 0], [notQbar, 0, orQbar, 1], [orQbar, 0, notQ, 0],
        [r, 0, orQ, 0], [notQ, 0, orQ, 1], [orQ, 0, notQbar, 0],
        [notQ, 0, ledQ, 0], [notQbar, 0, ledQbar, 0]
      ];
      notQ.output = 1;
      orQ.output = 1;
      for (const [from, output, to, input] of connections) {
        const id = `w-${crypto.randomUUID().slice(0, 8)}`;
        wires.set(id, { id, from: pinId(from.id, 'out', output), to: pinId(to.id, 'in', input) });
        wireValues.set(id, from.output);
      }
      document.querySelector('#board-name').textContent = 'SR latch';
      setMessage('SR latch ready. Pulse SET or RESET, then return it to low to hold the state.');
    } else {
      const a = addNode('TOGGLE', 96, 250);
      const b = addNode('TOGGLE', 96, 418);
      const xor = addNode('XOR', 365, 286);
      const and = addNode('AND', 365, 418);
      const sum = addNode('LED', 650, 286);
      const carry = addNode('LED', 650, 418);
      const connections = [[a, 0, xor, 0], [b, 0, xor, 1], [a, 0, and, 0], [b, 0, and, 1], [xor, 0, sum, 0], [and, 0, carry, 0]];
      for (const [from, output, to, input] of connections) {
        const id = `w-${crypto.randomUUID().slice(0, 8)}`;
        wires.set(id, { id, from: pinId(from.id, 'out', output), to: pinId(to.id, 'in', input) });
        wireValues.set(id, 0);
      }
      document.querySelector('#board-name').textContent = 'Half adder';
      setMessage('Half adder loaded. Toggle either input and single-step to see sum and carry.');
    }
    render();
    queueSave();
  }

  document.querySelectorAll('[data-add]').forEach(button => button.addEventListener('click', () => placeComponent(button.dataset.add)));
  document.querySelector('#load-latch').addEventListener('click', () => loadPreset('latch'));
  document.querySelector('#load-half').addEventListener('click', () => loadPreset('half'));
  document.querySelector('#clear-button').addEventListener('click', () => {
    setRunning(false);
    clearGraph();
    document.querySelector('#board-name').textContent = 'Untitled circuit';
    setMessage('Board cleared.');
  });
  ui.delete.addEventListener('click', () => { if (selectedNode) removeNode(selectedNode); });
  ui.play.addEventListener('click', () => setRunning(!running));
  document.querySelector('#step-button').addEventListener('click', stepSimulation);
  ui.speed.addEventListener('input', () => {
    ui.speedLabel.textContent = `${ui.speed.value} Hz`;
    if (running) setRunning(true);
  });
  document.querySelector('#export-button').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(serialize(), null, 2)], { type: 'application/json' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = 'gatecraft-circuit.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  });
  document.querySelector('#import-button').addEventListener('click', () => document.querySelector('#file-input').click());
  document.querySelector('#file-input').addEventListener('change', async event => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      loadCircuit(JSON.parse(await file.text()));
      document.querySelector('#board-name').textContent = file.name.replace(/\.json$/i, '').slice(0, 32);
      setMessage(`Loaded ${file.name}.`);
    } catch (error) {
      setMessage(error.message || 'Could not read this circuit file.');
    }
    event.target.value = '';
  });

  board.addEventListener('pointerdown', event => {
    const target = event.target;
    const point = pointFromEvent(event);
    const pin = target.closest?.('[data-pin]');
    if (pin) {
      const pinValue = pin.dataset.pin;
      const direction = pin.dataset.direction;
      if (direction === 'out') {
        pendingOutput = pinValue;
        wireHelp.classList.add('visible');
        drag = { pointer: point };
        render();
        return;
      }
      if (direction === 'in' && pendingOutput) {
        const connected = addWire(pendingOutput, pinValue);
        cancelWire();
        if (!connected) render();
        return;
      }
      return;
    }
    const wire = target.closest?.('[data-wire]');
    if (wire) { removeWire(wire.dataset.wire); return; }
    const gate = target.closest?.('[data-node]');
    if (gate) {
      const node = nodes.get(gate.dataset.node);
      selectedNode = node.id;
      if (node.type === 'TOGGLE' && target.closest('.gate-toggle')) {
        node.state = node.state ? 0 : 1;
        node.output = node.state;
        render();
        queueSave();
        setMessage(`${node.state ? 'HIGH' : 'LOW'} signal set on ${node.id.toUpperCase()}.`);
        return;
      }
      if (target.closest('.gate-head')) {
        drag = { nodeId: node.id, offsetX: point.x - node.x, offsetY: point.y - node.y };
        board.setPointerCapture(event.pointerId);
      }
      render();
      return;
    }
    if (pendingOutput) cancelWire();
    selectedNode = null;
    render();
  });

  board.addEventListener('pointermove', event => {
    if (!drag) return;
    const point = pointFromEvent(event);
    if (drag.nodeId) {
      const node = nodes.get(drag.nodeId);
      if (!node) return;
      node.x = Math.max(0, Math.min(WIDTH - definitions[node.type].width, snap(point.x - drag.offsetX)));
      node.y = Math.max(0, Math.min(HEIGHT - 76, snap(point.y - drag.offsetY)));
      render();
    } else if (pendingOutput) {
      drag.pointer = point;
      render();
    }
  });
  board.addEventListener('pointerup', () => {
    if (drag?.nodeId) queueSave();
    if (!pendingOutput) drag = null;
  });
  board.addEventListener('dblclick', event => {
    const gate = event.target.closest?.('[data-node]');
    if (!gate) return;
    const node = nodes.get(gate.dataset.node);
    if (node?.type === 'TOGGLE') {
      node.state = node.state ? 0 : 1;
      render();
      queueSave();
    }
  });
  document.querySelector('#cancel-wire').addEventListener('click', cancelWire);
  window.addEventListener('keydown', event => {
    if (event.key === 'Escape') cancelWire();
    if ((event.key === 'Delete' || event.key === 'Backspace') && selectedNode && !['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) removeNode(selectedNode);
  });

  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) loadCircuit(JSON.parse(saved));
    else render();
  } catch {
    render();
    setMessage('Could not restore the last board. Start with a component or preset.');
  }
})();
