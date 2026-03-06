console.log("[client] client.js loaded");

let ws;
let myPlayerId = null;
let currentMode = "white";
let lastDiceId = null; // To track if we have a new roll
let lastGameData = null;

// ---------------------------------------------------------
// CONNECT
// ---------------------------------------------------------
function connect() {
  console.log("[client] Connecting WebSocket…");

  ws = new WebSocket(`ws://${location.host}`);

  ws.onopen = () => {
    console.log("[client] WebSocket connected");
  };

  ws.onmessage = (msg) => {
    console.log("[client] Received:", msg.data);
    const data = JSON.parse(msg.data);

    if (data.type === "joined") {
      myPlayerId = data.player.id;
      console.log("[client] Joined game. My ID:", myPlayerId);
      showInGameUI();
      renderGame(data.game);
    }

    if (data.type === "update") {
      renderGame(data.game);
    }

    if (data.type === "error") {
      showError(data.message);
    }

    if (data.type === "gameOver") {
      handleGameOver(data);
    }
  };

  ws.onclose = () => console.log("[client] WebSocket closed");
}

connect();

// ---------------------------------------------------------
// SEND
// ---------------------------------------------------------
function send(action, payload = {}) {
  console.log("[client] Sending:", action, payload);
  console.log("[client] ws.readyState =", ws.readyState);
  ws.send(JSON.stringify({ action, payload }));
}

// ---------------------------------------------------------
// LOBBY BUTTONS
// ---------------------------------------------------------
document.getElementById("createBtn").onclick = () => {
  console.log("[client] Create Game clicked");
  myPlayerId = null;
  const name = document.getElementById("nameInput").value.trim();
  if (!name) return showError("Enter your name first.");
  send("createGame", { name });
};

document.getElementById("joinBtn").onclick = () => {
  console.log("[client] Join Game clicked");
  myPlayerId = null;
  const name = document.getElementById("nameInput").value.trim();
  const gameId = document.getElementById("gameIdInput").value.trim();
  if (!name || !gameId) return showError("Enter name and game ID.");
  send("joinGame", { gameId, name });
};

// ---------------------------------------------------------
// SHOW IN-GAME UI
// ---------------------------------------------------------
function showInGameUI() {
  document.getElementById("lobby").style.display = "none";
  document.getElementById("inGame").style.display = "block";
}

// ---------------------------------------------------------
// RENDER GAME
// ---------------------------------------------------------
function renderGame(game) {
  lastGameData = game;
  clearError();

// If the turn has been reset (dice are null), clear the roll tracker
  if (!game.rolledThisTurn || !game.dice) {
    lastDiceId = null;
    currentMode = "white"; // Default back to white for the next turn
  }

  if (game.id) {
    const gameIdDisplay = document.getElementById("gameIdDisplay");
    gameIdDisplay.textContent = game.id;
    gameIdDisplay.classList.remove("game-over");
  }

  renderPlayers(game);
  renderDice(game);
  renderSheet(game);

  const playerList = document.getElementById("players");
  playerList.innerHTML = "";

  game.players.forEach(p => {
    const li = document.createElement("li");
    if (p.id === game.activePlayerId) li.classList.add("active");

    // Calculate current score for display
    const currentScore = computeScore(p);

    // Create Penalty "X" marks (Qwixx uses 4 boxes for penalties)
    let penaltyDots = "";
    for(let i=0; i<4; i++) {
        penaltyDots += (i < p.penalties) ? " <span class='penalty-x'>☒</span>" : " <span class='penalty-box'>☐</span>";
    }

    li.innerHTML = `
      <div class="player-info">
        <strong>${p.name}</strong>: ${currentScore} pts
        <div class="penalty-area">${penaltyDots}</div>
      </div>
    `;
    playerList.appendChild(li);
  });

  updateControls(game);
}

// ---------------------------------------------------------
// RENDER PLAYERS
// ---------------------------------------------------------
function renderPlayers(game) {
  const ul = document.getElementById("players");
  ul.innerHTML = "";

  for (const p of game.players) {
    const li = document.createElement("li");
    li.textContent = `${p.name} | Score: ${computeScore(p)} | Penalties: ${p.penalties}`;
    if (p.id === game.activePlayerId) li.classList.add("active");
    ul.appendChild(li);
  }
}

// ---------------------------------------------------------
// RENDER DICE
// ---------------------------------------------------------
function renderDice(game) {
  const dice = game.dice || {
    white1: 0, white2: 0, red: 0, yellow: 0, green: 0, blue: 0
  };

  setDieValue("die-white1", dice.white1);
  setDieValue("die-white2", dice.white2);
  setDieValue("die-red", dice.red);
  setDieValue("die-yellow", dice.yellow);
  setDieValue("die-green", dice.green);
  setDieValue("die-blue", dice.blue);
}

function setDieValue(id, value) {
  document.getElementById(id).setAttribute("data-value", value);
}

// ---------------------------------------------------------
// RENDER SHEET
// ---------------------------------------------------------
function renderSheet(game) {
  lastGameData = game; // Save state for mode switching
  const sheetDiv = document.getElementById("sheet");
  sheetDiv.innerHTML = "";

  const myPlayer = game.players.find(p => p.id === myPlayerId);
  if (!myPlayer) return;

  const isMyTurn = (game.activePlayerId === myPlayerId);
  const rows = ['red', 'yellow', 'green', 'blue'];

  rows.forEach(color => {
    const rowData = myPlayer.scoreSheet[color];
    const rowContainer = document.createElement("div");
    const isPending = game.pendingLocks && game.pendingLocks.includes(color);
    const isGloballyLocked = game.lockedRows[color];

    rowContainer.className = `row ${color}`;
    if (isGloballyLocked) rowContainer.classList.add("locked");
    if (isPending && !rowData.locked) rowContainer.classList.add("pending-lock");

    // Rows are 2-12, except Green/Blue which are 12-2
    const isDescending = (color === 'green' || color === 'blue');
    const numbers = isDescending 
      ? [12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2] 
      : [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

    numbers.forEach(num => {
      const btn = document.createElement("button");
      btn.className = "number-btn";
      btn.textContent = num;

     const marks = myPlayer.scoreSheet[color].marks;
     const isMarked = myPlayer.scoreSheet[color].marks.includes(num);
     if (isMarked) {
       btn.classList.add("marked");
       btn.textContent = "X"; // Common Qwixx style is to put an X over the white background
     }
      let canClick = false;

      // Only evaluate if dice are rolled and row isn't locked
      if (game.rolledThisTurn && !isMarked && !myPlayer.scoreSheet[color].locked && !myPlayer.turnDone) {
        // CHECK MODE: WHITE
        if (currentMode === "white") {
          const whiteSum = game.dice.white1 + game.dice.white2;
          if (num === whiteSum && isMoveSequentiallyValid(marks, num, isDescending)) {
            canClick = true;
          }
        }

        // CHECK MODE: COLOR (Active Player Only)
        else if (currentMode === "color" && isMyTurn) {
          const sum1 = game.dice.white1 + game.dice[color];
          const sum2 = game.dice.white2 + game.dice[color];
          if ((num === sum1 || num === sum2) && isMoveSequentiallyValid(marks, num, isDescending)) {
            canClick = true;
          }
        }
      }

      if (canClick) {
        btn.classList.add("available");
        btn.onclick = () => {
          const action = (currentMode === "white") ? "chooseWhite" : "chooseColor";
          send(action, { color, number: num });
        };
      } else {
        btn.disabled = true;
      }

      rowContainer.appendChild(btn);
    });
    const lockDiv = document.createElement("div");
    lockDiv.className = "lock-cell";
    lockDiv.innerHTML = rowData.locked ? "🔒" : "🔓"; // Closed if locked, open if not
    rowContainer.appendChild(lockDiv);
    sheetDiv.appendChild(rowContainer);
  });
}

// Helper: Ensure we only mark to the right of existing marks
function isMoveSequentiallyValid(marks, num, isDescending) {
  if (marks.length === 0) return true;
  const lastMark = marks[marks.length - 1];
  return isDescending ? num < lastMark : num > lastMark;
}

// ---------------------------------------------------------
// CONTROLS
// ---------------------------------------------------------
function updateControls(game) {
  const myPlayer = game.players.find(p => p.id === myPlayerId);
  if (!myPlayer) return;

  const isMyTurn = game.activePlayerId === myPlayerId;
  const hasRolled = game.rolledThisTurn;
  const isFinished = myPlayer.turnDone; // <--- The server state

  // Roll button: only if it's your turn, no dice rolled yet, and you aren't done
  document.getElementById("rollBtn").disabled = !isMyTurn || hasRolled || isFinished;

  // Undo and End Turn: only if dice are out and you aren't done
  const canAct = hasRolled && !isFinished;
  document.getElementById("undoBtn").disabled = !canAct;
  document.getElementById("endTurnBtn").disabled = !canAct;

  // Mode buttons: lock them too if the turn is over
  document.getElementById("modeWhiteBtn").disabled = isFinished;
  document.getElementById("modeColorBtn").disabled = !isMyTurn || !hasRolled || isFinished;

  // Visual highlight for active mode
  document.getElementById("modeWhiteBtn").classList.toggle("active", currentMode === "white");
  document.getElementById("modeColorBtn").classList.toggle("active", currentMode === "color");
}

// ---------------------------------------------------------
// GAME OVER
// ---------------------------------------------------------
function handleGameOver(data) {
  const gameIdDisplay = document.getElementById("gameIdDisplay");
  gameIdDisplay.textContent = "🏆 FINAL SCORES";
  gameIdDisplay.classList.add("game-over");

  // Disable all interaction permanently
  const buttons = ["rollBtn", "undoBtn", "endTurnBtn", "modeWhiteBtn", "modeColorBtn"];
  buttons.forEach(id => {
    const btn = document.getElementById(id);
    if (btn) btn.disabled = true;
  });

  // Display final results using the full player objects provided
  renderFinalResults(data.results);
}

function renderFinalResults(players) {
  const playerList = document.getElementById("players");
  playerList.innerHTML = ""; // Clear list to show final standing

  // Sort players by score descending
  const sorted = [...players].sort((a, b) => computeScore(b) - computeScore(a));

  sorted.forEach((p, index) => {
    const li = document.createElement("li");
    const score = computeScore(p);
    li.style.fontSize = index === 0 ? "1.4rem" : "1.1rem";
    li.style.border = index === 0 ? "2px solid gold" : "1px solid #ddd";

    li.innerHTML = `
      <strong>${index === 0 ? "🥇 " : ""}${p.name}</strong>: 
      ${score} pts 
      <small>(Penalties: ${p.penalties || 0})</small>
    `;
    playerList.appendChild(li);
  });
}

function computeScore(p) {
  // Defensive check: ensure scoreSheet exists
  if (!p || !p.scoreSheet) return 0;

  let total = 0;
  const colors = ['red', 'yellow', 'green', 'blue'];

  colors.forEach(color => {
    const row = p.scoreSheet[color];
    if (row && row.marks) {
      const n = row.marks.length;
      // Qwixx scoring formula: n(n+1)/2
      total += (n * (n + 1)) / 2;
      if (row.locked) total += 6;
    }
  });

  total -= (p.penalties || 0) * 5;
  return total;
}

// ---------------------------------------------------------
// ERROR HANDLING
// ---------------------------------------------------------
function showError(msg) {
  document.getElementById("error").textContent = msg;
}

function clearError() {
  document.getElementById("error").textContent = "";
}

window.onload = () => {
  document.getElementById("rollBtn").onclick = () => {
    console.log("[client] Roll Dice clicked");
    send("rollDice");
  };

  document.getElementById("startGameBtn").onclick = () => {
    console.log("[client] Start Game clicked");
    send("startGame");
  };

  document.getElementById("undoBtn").onclick = () => {
    console.log("[client] Undo clicked");
    send("undo");
  };

  document.getElementById("endTurnBtn").onclick = () => {
    console.log("[client] End Turn clicked");

    // Immediately disable to prevent double-clicks
    document.getElementById("endTurnBtn").disabled = true;
    document.getElementById("undoBtn").disabled = true;
    send("endTurn");
  };

  document.getElementById("modeWhiteBtn").onclick = () => {
    currentMode = "white";
    if (lastGameData) {
      renderSheet(lastGameData);
      updateControls(lastGameData); // Force immediate visual highlight change
    }
  };

  document.getElementById("modeColorBtn").onclick = () => {
    if (document.getElementById("modeColorBtn").disabled) return;
    currentMode = "color";
    if (lastGameData) {
      renderSheet(lastGameData);
      updateControls(lastGameData); // Force immediate visual highlight change
    }
  };
};
