/* -------------------------------------------------------
   QWIXX GAME LOGIC MODULE
--------------------------------------------------------*/

function initScoreSheet() {
  return {
    red:    { marks: [], locked: false },
    yellow: { marks: [], locked: false },
    green:  { marks: [], locked: false },
    blue:   { marks: [], locked: false }
  };
}

/* -------------------------------------------------------
   DICE ROLLING
--------------------------------------------------------*/
function rollDice() {
  return {
    white1: rand(),
    white2: rand(),
    red: rand(),
    yellow: rand(),
    green: rand(),
    blue: rand()
  };
}

function rand() {
  return Math.floor(Math.random() * 6) + 1;
}

/* -------------------------------------------------------
   VALID WHITE CHOICE
   White dice sum is always the same for all colors.
--------------------------------------------------------*/
function validWhiteChoices(dice) {
  return {
    number: dice.white1 + dice.white2
  };
}

/* -------------------------------------------------------
   VALID COLOR CHOICES
   Active player only.
--------------------------------------------------------*/
function validColorChoices(dice, playerState) {
  const sums = {
    red: dice.white1 + dice.red,
    yellow: dice.white1 + dice.yellow,
    green: dice.white1 + dice.green,
    blue: dice.white1 + dice.blue
  };

  const result = {};

  for (const color of Object.keys(sums)) {
    const num = sums[color];
    const row = playerState.scoreSheet[color];
    const rowNumbers = ROWS[color];

    // Must be in the row
    if (!rowNumbers.includes(num)) {
      result[color] = null;
      continue;
    }

    // Must be to the right of last mark
    if (!canMark(playerState.scoreSheet, color, num)) {
      result[color] = null;
      continue;
    }

    result[color] = num;
  }

  return result;
}

/* -------------------------------------------------------
   CAN MARK?
   Enforces:
   - Rightward-only progression
   - Cannot mark locked rows
--------------------------------------------------------*/
function canMark(rowState, rowNumbers, number) {
  if (rowState.locked) return false;

  const idx = rowNumbers.indexOf(number);
  if (idx === -1) return false;

  if (rowState.marks.length === 0) return true;

  const last = rowState.marks[rowState.marks.length - 1];
  const lastIdx = rowNumbers.indexOf(last);

  return idx > lastIdx;
}

/* -------------------------------------------------------
   APPLY MARK
--------------------------------------------------------*/
function applyMark(scoreSheet, color, number) {
  scoreSheet[color].marks.push(number);
}

/* -------------------------------------------------------
   TRY LOCK
   A row locks if:
   - The last number in the row is marked
   - AND the row has at least 5 marks
--------------------------------------------------------*/
function tryLock(scoreSheet, color, number) {
  const row = scoreSheet[color];
  const rowNumbers = {
    red:    [2,3,4,5,6,7,8,9,10,11,12],
    yellow: [2,3,4,5,6,7,8,9,10,11,12],
    green:  [12,11,10,9,8,7,6,5,4,3,2],
    blue:   [12,11,10,9,8,7,6,5,4,3,2]
  }[color];

  const lastNumber = rowNumbers[rowNumbers.length - 1];

  if (number === lastNumber && row.marks.length >= 5) {
    row.locked = true;
  }
}

/* -------------------------------------------------------
   SCORE CALCULATION
   Qwixx scoring:
   n marks → score = n(n+1)/2
   + 6 points if locked
   - 5 points per penalty
--------------------------------------------------------*/
function totalScore(player) {
  let score = 0;

  for (const color of ['red', 'yellow', 'green', 'blue']) {
    const n = player.scoreSheet[color].marks.length;
    if (n > 0) {
      score += (n * (n + 1)) / 2;
    }
    if (player.scoreSheet[color].locked) {
      score += 6;
    }
  }

  score -= player.penalties * 5;

  return score;
}

/* -------------------------------------------------------
   GAME OVER CONDITIONS
   Game ends if:
   - 2 rows are locked
   - OR a player has 4 penalties
--------------------------------------------------------*/
function isGameOver(game) {
  // Count how many rows are globally locked in the game state
  const lockedCount = Object.values(game.lockedRows).filter(locked => locked === true).length;

  if (lockedCount >= 2) return true;

  // Check if any player has reached 4 penalties
  for (const p of game.players) {
    if (p.penalties >= 4) return true;
  }

  return false;
}

/* -------------------------------------------------------
   EXPORTS
--------------------------------------------------------*/
module.exports = {
  initScoreSheet,
  rollDice,
  validWhiteChoices,
  validColorChoices,
  canMark,
  applyMark,
  tryLock,
  totalScore,
  isGameOver
};

