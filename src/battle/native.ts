// BattleUnit.state (OpenSamurai/source/battle.h and battle.c run_state).
export enum UnitState {
  Gone = 0,
  Defending = 1,
  Idle = 2,
  Selected = 3,
  FormationRoute = 4,
  Moving = 5,
  Projectile = 6,
  Wheeling = 7,
  TurningToAttacker = 8,
  FallingBack = 10,
  Routed = 11,
  Charging = 12,
  Melee = 13,
  Shooting = 14,
}

// Low three bits of BattleUnit.flags. The browser receives no volley records.
export enum UnitKind {
  General = 0,
  Infantry = 1,
  Cavalry = 2,
  Archers = 3,
  Musketeers = 4,
  Arrows = 5,
  MusketBalls = 6,
}

export const isMeleeKind = (kind: UnitKind) => kind === UnitKind.Infantry || kind === UnitKind.Cavalry;

// Order.action (native/fieldwork.c). A turn, for example, enters Moving,
// even though its order code coincides with the Selected state.
export enum OrderCode {
  None = 0,
  Hold = 1,
  Stop = 2,
  Turn = 3,
  March = 5,
  Charge = 12,
  MarchKeepingFacing = 15,
}
