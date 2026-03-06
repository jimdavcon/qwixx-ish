// ---------------------------------------------------------
// SERVER.JS — Qwixx with WebSocket, Diagnostics, Safe Broadcast
// ---------------------------------------------------------

const http = require("http");
const WebSocket = require("ws");
const { v4: uuidv4 } = require("uuid");
const fs = require("fs");
const path = require("path");

// ---------------------------------------------------------
// STATIC FILE SERVER
// ---------------------------------------------------------
const server = http.createServer((req, res) => {
  console.log(`[http] Request: ${req.url}`);

  let filePath = req.url === "/" ? "/index.html" : req.url;
  filePath = path.join(__dirname, filePath);

  const ext = path.extname(filePath).toLowerCase();
  const contentType =
    ext === ".html" ? "text/html" :
    ext === ".js"   ? "text/javascript" :
    ext === ".css"  ? "text/css" :
    ext === ".svg"  ? "image/svg+xml" :
    "application/octet-stream";

  fs.readFile(filePath, (err, data) => {
    if (err) {
      console.log(`[http] 404 Not Found: ${filePath}`);
      res.writeHead(404);
      res.end("404 Not Found");
      return;
    }
    console.log(`[http] 200 OK: ${filePath}`);
    res.writeHead(200, { "Content-Type": contentType });
    res.end(data);
  });
});

// ---------------------------------------------------------
// WEBSOCKET SERVER
// ---------------------------------------------------------
const wss = new WebSocket.Server({ server });
console.log("[server] WebSocket server created");

const games = new Map();

// ---------------------------------------------------------
// SANITIZATION HELPERS
// ---------------------------------------------------------
function sanitizePlayer(p) {
  return {
    id: p.id,
    name: p.name,
    scoreSheet: p.scoreSheet,
    penalties: p.penalties,
    turnDone: p.turnDone,
    whiteMarkedThisTurn: p.whiteMarkedThisTurn,
    colorMarkedThisTurn: p.colorMarkedThisTurn
  };
}

function sanitizeGame(game) {
  return {
    id: game.id,
    players: game.players.map(sanitizePlayer),
    activePlayerId: game.activePlayerId,
    dice: game.dice,
    rolledThisTurn: game.rolledThisTurn,
    lockedRows: game.lockedRows,
    state: game.state
  };
}

// ---------------------------------------------------------
// SAFE BROADCAST
// ---------------------------------------------------------
function broadcast(game, msg) {
  console.log(`[broadcast] Sending '${msg.type}' to ${game.players.length} players`);

  const safeMsg = {
    ...msg,
    game: sanitizeGame(game)
  };

  const json = JSON.stringify(safeMsg);

  for (const p of game.players) {
    if (p.ws.readyState === WebSocket.OPEN) {
      console.log(`[broadcast] → Sent to ${p.name}`);
      p.ws.send(json);
    } else {
      console.log(`[broadcast] → SKIPPED ${p.name} (socket not open)`);
    }
  }
}

// ---------------------------------------------------------
// SAFE DIRECT SEND
// ---------------------------------------------------------
function sendToPlayer(player, msg) {
  console.log(`[sendToPlayer] Sending '${msg.type}' to ${player.name}`);

  const safeMsg = {
    ...msg,
    game: msg.game ? sanitizeGame(msg.game) : undefined
  };

  if (player.ws.readyState === WebSocket.OPEN) {
    player.ws.send(JSON.stringify(safeMsg));
  }
}

// ---------------------------------------------------------
// FIND GAME + PLAYER
// ---------------------------------------------------------
function findGameAndPlayerBySocket(ws) {
  console.log("[lookup] Searching for player by socket…");

  for (const game of games.values()) {
    for (const player of game.players) {
      if (player.ws === ws) {
        console.log(`[lookup] Found player ${player.name} in game ${game.id}`);
        return { game, player };
      }
    }
  }

  console.log("[lookup] No matching player found");
  return { game: null, player: null };
}

// ---------------------------------------------------------
// GAME CREATION
// ---------------------------------------------------------
function createGame(playerName, ws) {
  console.log(`[createGame] Creating new game for ${playerName}`);

  const gameId = uuidv4().slice(0, 6).toLowerCase();

  const player = {
    id: uuidv4(),
    name: playerName,
    ws,
    scoreSheet: {
      red: { marks: [], locked: false },
      yellow: { marks: [], locked: false },
      green: { marks: [], locked: false },
      blue: { marks: [], locked: false }
    },
    penalties: 0,
    turnDone: false,
    whiteMarkedThisTurn: false,
    colorMarkedThisTurn: false
  };

  const game = {
    id: gameId,
    players: [player],
    activePlayerId: player.id,
    dice: null,
    rolledThisTurn: false,
    lockedRows: { red:false, yellow:false, green:false, blue:false },
    pendingLocks: [], // Track colors that will lock at the end of this turn
    state: "lobby"
  };

  games.set(gameId, game);

  sendToPlayer(player, {
    type: "joined",
    game,
    player: sanitizePlayer(player)
  });

  console.log(`[createGame] Game ${gameId} created successfully`);
}

// ---------------------------------------------------------
// JOIN GAME
// ---------------------------------------------------------
function joinGame(gameId, playerName, ws) {
  console.log(`[joinGame] Player ${playerName} joining ${gameId}`);

  const game = games.get(gameId);
  if (!game) {
    console.log("[joinGame] ERROR: Game not found");
    ws.send(JSON.stringify({ type: "error", message: "Game not found." }));
    return;
  }

  const player = {
    id: uuidv4(),
    name: playerName,
    ws,
    scoreSheet: {
      red: { marks: [], locked: false },
      yellow: { marks: [], locked: false },
      green: { marks: [], locked: false },
      blue: { marks: [], locked: false }
    },
    penalties: 0,
    turnDone: false,
    whiteMarkedThisTurn: false,
    colorMarkedThisTurn: false
  };

  game.players.push(player);

  sendToPlayer(player, {
    type: "joined",
    game,
    player: sanitizePlayer(player)
  });

  broadcast(game, { type: "update" });

  console.log(`[joinGame] ${playerName} successfully joined ${gameId}`);
}

// ---------------------------------------------------------
// START GAME
// ---------------------------------------------------------
function handleStartGame(ws) {
  console.log("[startGame] Request received");

  const { game, player } = findGameAndPlayerBySocket(ws);
  if (!game || !player) return;

  if (game.state !== "lobby") {
    sendToPlayer(player, { type: "error", message: "Game already started." });
    return;
  }

  const idx = Math.floor(Math.random() * game.players.length);
  game.activePlayerId = game.players[idx].id;
  game.state = "in_progress";

  console.log(`[startGame] Game ${game.id} started. Active: ${game.players[idx].name}`);

  broadcast(game, { type: "update" });
}

// ---------------------------------------------------------
// DICE ROLL
// ---------------------------------------------------------
function rollDie() {
  return Math.floor(Math.random() * 6) + 1;
}

function handleRollDice(ws) {
  const { game, player } = findGameAndPlayerBySocket(ws);
  if (!game || game.activePlayerId !== player.id || game.rolledThisTurn) return;

  // 1. Roll the dice
  game.dice = {
    white1: Math.floor(Math.random() * 6) + 1,
    white2: Math.floor(Math.random() * 6) + 1,
    red:    Math.floor(Math.random() * 6) + 1,
    yellow: Math.floor(Math.random() * 6) + 1,
    green:  Math.floor(Math.random() * 6) + 1,
    blue:   Math.floor(Math.random() * 6) + 1
  };

  // 2. Set the flag that enables buttons for everyone
  game.rolledThisTurn = true;

  // 3. Reset turnDone for everyone just in case someone was "done" from a previous state
  game.players.forEach(p => p.turnDone = false);

  broadcast(game, { type: "update" });
}

// ---------------------------------------------------------
// ROW LOGIC
// ---------------------------------------------------------
const ROWS = {
  red:    [2,3,4,5,6,7,8,9,10,11,12],
  yellow: [2,3,4,5,6,7,8,9,10,11,12],
  green:  [12,11,10,9,8,7,6,5,4,3,2],
  blue:   [12,11,10,9,8,7,6,5,4,3,2]
};

function canMark(player, color, number) {
  const row = player.scoreSheet[color];
  // Only block if the row was locked in a PREVIOUS turn
  if (player.scoreSheet[color].locked) return false; 

  const nums = ROWS[color];
  const idx = nums.indexOf(number);
  if (idx === -1) return false;

  if (row.marks.length === 0) return true;

  const last = row.marks[row.marks.length - 1];
  return idx > nums.indexOf(last);
}

function lockRowIfNeeded(game, color, player) {
  const nums = ROWS[color];
  const row = player.scoreSheet[color];
  const lastNum = nums[nums.length - 1];

  // Qwixx Rule: Must have 5+ marks to lock
  if (row.marks.includes(lastNum) && row.marks.length >= 5 && !row.locked) {
    row.locked = true; // Lock only for THIS player immediately

    if (!game.pendingLocks.includes(color)) {
      game.pendingLocks.push(color); // Flag for global locking later
    }

    console.log(`[lockRow] ${player.name} is closing ${color}. Pending global lock.`);
    broadcast(game, { type: "update" });
  }
}

// ---------------------------------------------------------
// WHITE SELECTION
// ---------------------------------------------------------
function handleChooseWhite(ws, { color, number }) {
  console.log(`[chooseWhite] ${color} ${number}`);

  const { game, player } = findGameAndPlayerBySocket(ws);
  if (!game || !player) return;

  if (!game.rolledThisTurn) return;

  if (player.whiteMarkedThisTurn) return;

  if (player.colorMarkedThisTurn) {
    sendToPlayer(player, { type: "error", message: "Already used color." });
    return;
  }

  const whiteSum = game.dice.white1 + game.dice.white2;
  if (number !== whiteSum) return;

  if (!canMark(player, color, number)) return;

  player.scoreSheet[color].marks.push(number);
  player.whiteMarkedThisTurn = true;

  lockRowIfNeeded(game, color, player);

  broadcast(game, { type: "update" });
}

// ---------------------------------------------------------
// COLOR SELECTION
// ---------------------------------------------------------
function handleChooseColor(ws, { color, number }) {
  console.log(`[chooseColor] ${color} ${number}`);

  const { game, player } = findGameAndPlayerBySocket(ws);
  if (!game || !player) return;

  if (!game.rolledThisTurn) return;

  if (game.activePlayerId !== player.id) return;

  if (player.colorMarkedThisTurn) return;

  const row = player.scoreSheet[color];
  if (row.locked) return;

  const d = game.dice;
  const dieValue =
    color === "red"    ? d.red :
    color === "yellow" ? d.yellow :
    color === "green"  ? d.green :
                         d.blue;

  const sum1 = d.white1 + dieValue;
  const sum2 = d.white2 + dieValue;

  if (number !== sum1 && number !== sum2) return;

  if (!canMark(player, color, number)) return;

  player.scoreSheet[color].marks.push(number);
  player.colorMarkedThisTurn = true;

  lockRowIfNeeded(game, color, player);

  broadcast(game, { type: "update" });
}

// ---------------------------------------------------------
// UNDO
// ---------------------------------------------------------
function handleUndo(ws) {
  const { game, player } = findGameAndPlayerBySocket(ws);
  if (!game || !player || player.turnDone) return;

  // Reset the turn's marking flags
  player.whiteMarkedThisTurn = false;
  player.colorMarkedThisTurn = false;

  // Logic to actually remove the last mark from the scoresheet
  // (Assuming you store history or just pop the last mark)
  // ...

  broadcast(game, { type: "update" });
}

// ---------------------------------------------------------
// END TURN
// ---------------------------------------------------------
function handleEndTurn(ws) {
  const { game, player } = findGameAndPlayerBySocket(ws);
  if (!game || !player || player.turnDone) return;

  // QWIXX RULE: If the ACTIVE player ends their turn without marking 
  // at least one number, they receive a penalty (-5 points).
  const isActivePlayer = (game.activePlayerId === player.id);
  const markedAnything = player.whiteMarkedThisTurn || player.colorMarkedThisTurn;

  if (isActivePlayer && !markedAnything) {
    player.penalties = (player.penalties || 0) + 1;
    console.log(`[penalty] ${player.name} failed to mark. Total penalties: ${player.penalties}`);
  }

  player.turnDone = true;

  // Check for Game Over (4 penalties end the game)
  if (player.penalties >= 4) {
    game.state = "game_over";
    broadcast(game, { type: "gameOver", results: game.players });
    return;
  }

  // Standard transition logic...
  const allDone = game.players.every(p => p.turnDone);
  if (allDone) {
    resetTurnState(game);
  } else {
    broadcast(game, { type: "update" });
  }
}

function advanceActivePlayer(game) {
  const idx = game.players.findIndex(p => p.id === game.activePlayerId);
  const next = (idx + 1) % game.players.length;
  game.activePlayerId = game.players[next].id;

  console.log(`[turn] Active player is now ${game.players[next].name}`);
}

function resetTurnState(game) {
  console.log("[server] Resetting turn state for all players");

  // 1. Finalize any rows that were flagged to be locked
  game.pendingLocks.forEach(color => {
    game.lockedRows[color] = true;
    game.players.forEach(p => {
      p.scoreSheet[color].locked = true;
    });
  });
  game.pendingLocks = [];

  // 2. The Critical Reset
  game.rolledThisTurn = false;
  game.dice = null;

  game.players.forEach(p => {
    p.turnDone = false;           // <--- THIS enables the buttons again
    p.whiteMarkedThisTurn = false;
    p.colorMarkedThisTurn = false;
  });

  // 3. Advance to the next active player if necessary 
  // (Logic depends on if you rotate every roll or every 'round')
  const currentIndex = game.players.findIndex(p => p.id === game.activePlayerId);
  game.activePlayerId = game.players[(currentIndex + 1) % game.players.length].id;

  broadcast(game, { type: "update" });
}

// ---------------------------------------------------------
// END GAME
// ---------------------------------------------------------
function checkGameOver(game) {
  let locked = 0;
  for (const c of ["red", "yellow", "green", "blue"]) {
    if (game.lockedRows[c]) locked++;
  }

  if (locked >= 2) return true;

  for (const p of game.players) {
    if (p.penalties >= 4) return true;
  }

  return false;
}

function endGame(game) {
  console.log(`[gameOver] Game ${game.id} ending`);

  const results = game.players.map(p => ({
    name: p.name,
    score: computeScore(p)
  }));

  broadcast(game, { type: "gameOver", results });

  games.delete(game.id);
}

function computeScore(p) {
  let score = 0;
  for (const c of ["red", "yellow", "green", "blue"]) {
    const marks = p.scoreSheet[c].marks.length;
    if (marks > 0) score += (marks * (marks + 1)) / 2;
    if (p.scoreSheet[c].locked) score += 6;
  }
  score -= p.penalties * 5;
  return score;
}

// ---------------------------------------------------------
// WEBSOCKET CONNECTION HANDLER
// ---------------------------------------------------------
wss.on("connection", (ws) => {
  console.log("[ws] New client connected");

  ws.on("message", (msg) => {
    console.log("[ws] Raw message received:", msg);

    let data;
    try { data = JSON.parse(msg); }
    catch {
      console.log("[ws] Invalid JSON");
      return;
    }

    const { action, payload } = data;
    console.log(`[ws] Action: ${action}`, payload);

    if (action === "createGame") createGame(payload.name, ws);
    if (action === "joinGame") joinGame(payload.gameId, payload.name, ws);
    if (action === "startGame") handleStartGame(ws);
    if (action === "rollDice") handleRollDice(ws);
    if (action === "chooseWhite") handleChooseWhite(ws, payload);
    if (action === "chooseColor") handleChooseColor(ws, payload);
    if (action === "undo") handleUndo(ws);
    if (action === "endTurn") handleEndTurn(ws);
  });

  ws.on("close", () => {
    console.log("[ws] Client disconnected");
  });
});

// ---------------------------------------------------------
// START SERVER
// ---------------------------------------------------------
const PORT = 3000;
server.listen(PORT, () => {
  console.log(`[server] Listening on port ${PORT}`);
});

