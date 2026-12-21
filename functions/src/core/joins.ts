/** Pure helper for the RTDB join/leave triggers (games/{pin}/players/{uid}). */

/** meta.full for a player count (joins are refused by the rules while full). */
export function fullAfterCount(playerCount: number, maxPlayers: number): boolean {
  return playerCount >= maxPlayers;
}
