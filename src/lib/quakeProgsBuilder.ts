/**
 * Clean-room QuakeC v6 `progs.dat` binary assembler for WebQuake.
 *
 * Emits a valid Quake 1 `progs.dat` (version 6, progheader_crc 5927) with:
 * - worldspawn: initializes normal lightstyle 0 ("m")
 * - info_player_start: spawn marker entity
 * - PutClientInServer: spawns the player at info_player_start with standard
 *   Quake walking physics (MOVETYPE_WALK, SOLID_SLIDEBOX, view_ofs 0 0 22,
 *   hull [-16 -16 -24]..[16 16 32], health 100, armor 100)
 * - PlayerPreThink: authentic Quake 1 jump handling (button2 + FL_ONGROUND +
 *   FL_JUMPRELEASED -> velocity.z += 270) and safety floor rescue
 * - All required Quake global hooks (main, StartFrame, PlayerPostThink,
 *   ClientConnect, ClientDisconnect, ClientKill, SetNewParms, SetChangeParms)
 */

const PR_VERSION = 6;
const PR_PROGHEADER_CRC = 5927;
const ENTITY_FIELDS = 106; // 0..104 standard + 105 gravity

const EV = {
  void: 0,
  string: 1,
  float: 2,
  vector: 3,
  entity: 4,
  field: 5,
  function: 6,
  pointer: 7,
} as const;

const OP = {
  done: 0,
  add_f: 6,
  sub_f: 8,
  load_f: 24,
  load_v: 25,
  address: 30,
  store_f: 31,
  store_v: 32,
  store_s: 33,
  store_ent: 34,
  store_fld: 35,
  storep_f: 37,
  storep_v: 38,
  storep_s: 39,
  jz: 50,
  jnz: 49,
  call0: 51,
  call1: 52,
  call2: 53,
  call3: 54,
  lt: 22,
  gt: 23,
  ge: 21,
  bitand: 64,
  bitor: 65,
} as const;

// Standard Quake global variable offsets (must match PR.globalvars in WebQuake)
const G = {
  ret: 1,
  parm0: 4,
  parm1: 7,
  parm2: 10,
  self: 28,
  other: 29,
  world: 30,
  time: 31,
  frametime: 32,
  mapname: 34,
  main: 82,
  StartFrame: 83,
  PlayerPreThink: 84,
  PlayerPostThink: 85,
  ClientKill: 86,
  ClientConnect: 87,
  PutClientInServer: 88,
  ClientDisconnect: 89,
  SetNewParms: 90,
  SetChangeParms: 91,
} as const;

// Standard Quake entity field offsets (must match PR.entvars in WebQuake)
const F = {
  modelindex: 0,
  absmin: 1,
  absmax: 4,
  ltime: 7,
  movetype: 8,
  solid: 9,
  origin: 10,
  origin_z: 12,
  oldorigin: 13,
  velocity: 16,
  velocity_z: 18,
  angles: 19,
  avelocity: 22,
  punchangle: 25,
  classname: 28,
  model: 29,
  frame: 30,
  skin: 31,
  effects: 32,
  mins: 33,
  maxs: 36,
  size: 39,
  touch: 42,
  use: 43,
  think: 44,
  blocked: 45,
  nextthink: 46,
  groundentity: 47,
  health: 48,
  frags: 49,
  weapon: 50,
  weaponmodel: 51,
  weaponframe: 52,
  currentammo: 53,
  ammo_shells: 54,
  ammo_nails: 55,
  ammo_rockets: 56,
  ammo_cells: 57,
  items: 58,
  takedamage: 59,
  chain: 60,
  deadflag: 61,
  view_ofs: 62,
  button0: 65,
  button1: 66,
  button2: 67,
  impulse: 68,
  fixangle: 69,
  v_angle: 70,
  idealpitch: 73,
  netname: 74,
  enemy: 75,
  flags: 76,
  colormap: 77,
  team: 78,
  max_health: 79,
  teleport_time: 80,
  armortype: 81,
  armorvalue: 82,
  waterlevel: 83,
  watertype: 84,
  ideal_yaw: 85,
  yaw_speed: 86,
  aiment: 87,
  goalentity: 88,
  spawnflags: 89,
  target: 90,
  targetname: 91,
  dmg_take: 92,
  dmg_save: 93,
  dmg_inflictor: 94,
  owner: 95,
  movedir: 96,
  message: 99,
  sounds: 100,
  noise: 101,
  noise1: 102,
  noise2: 103,
  noise3: 104,
  gravity: 105,
} as const;

interface Stmt {
  op: number;
  a: number;
  b: number;
  c: number;
}

interface Def {
  type: number;
  ofs: number;
  name: number;
}

interface FnDef {
  firstStatement: number;
  parmStart: number;
  locals: number;
  name: number;
  file: number;
  numParms: number;
  parmSize: number[];
}

export function buildCleanRoomProgsDat(): ArrayBuffer {
  // String table: index 0 must be empty string ""
  const stringBytes: number[] = [0];
  const stringMap = new Map<string, number>();
  stringMap.set('', 0);

  const internString = (s: string): number => {
    const existing = stringMap.get(s);
    if (existing !== undefined) return existing;
    const ofs = stringBytes.length;
    for (let i = 0; i < s.length; i++) {
      stringBytes.push(s.charCodeAt(i) & 0x7f);
    }
    stringBytes.push(0);
    stringMap.set(s, ofs);
    return ofs;
  };

  const fileNameOfs = internString('bitmaps.qc');

  // Globals array (32-bit slots, raw Int32/Float32 overlay)
  const MAX_GLOBALS = 256;
  const globalsBuf = new ArrayBuffer(MAX_GLOBALS * 4);
  const globalsI32 = new Int32Array(globalsBuf);
  const globalsF32 = new Float32Array(globalsBuf);
  let nextGlobal = 92; // 0..91 are Quake engine reserved globals

  const allocFloat = (v: number): number => {
    const idx = nextGlobal++;
    globalsF32[idx] = v;
    return idx;
  };
  const allocInt = (v: number): number => {
    const idx = nextGlobal++;
    globalsI32[idx] = v;
    return idx;
  };
  const allocVec = (x: number, y: number, z: number): number => {
    const idx = nextGlobal;
    nextGlobal += 3;
    globalsF32[idx] = x;
    globalsF32[idx + 1] = y;
    globalsF32[idx + 2] = z;
    return idx;
  };
  const allocTemp = (size = 1): number => {
    const idx = nextGlobal;
    nextGlobal += size;
    return idx;
  };

  // Statements (statement 0 is dummy DONE)
  const statements: Stmt[] = [{ op: OP.done, a: 0, b: 0, c: 0 }];
  const emit = (op: number, a: number, b: number, c: number): number => {
    const idx = statements.length;
    statements.push({ op, a, b, c });
    return idx;
  };

  // Functions (function 0 is dummy NULL)
  const functions: FnDef[] = [
    {
      firstStatement: 0,
      parmStart: 0,
      locals: 0,
      name: 0,
      file: fileNameOfs,
      numParms: 0,
      parmSize: [0, 0, 0, 0, 0, 0, 0, 0],
    },
  ];

  const addBuiltin = (name: string, builtinNum: number, parmSizes: number[]): number => {
    const fnIdx = functions.length;
    const ps = [0, 0, 0, 0, 0, 0, 0, 0];
    for (let i = 0; i < parmSizes.length; i++) ps[i] = parmSizes[i];
    functions.push({
      firstStatement: -builtinNum,
      parmStart: 0,
      locals: 0,
      name: internString(name),
      file: fileNameOfs,
      numParms: parmSizes.length,
      parmSize: ps,
    });
    return fnIdx;
  };

  const addFunction = (name: string, buildBody: () => void): number => {
    const firstStatement = statements.length;
    buildBody();
    emit(OP.done, 0, 0, 0);
    const fnIdx = functions.length;
    functions.push({
      firstStatement,
      parmStart: nextGlobal,
      locals: 0,
      name: internString(name),
      file: fileNameOfs,
      numParms: 0,
      parmSize: [0, 0, 0, 0, 0, 0, 0, 0],
    });
    return fnIdx;
  };

  // Builtin declarations (indices match PF.builtin in WebQuake PF.js)
  const fnSetOrigin = addBuiltin('setorigin', 2, [1, 3]);
  const fnSetModel = addBuiltin('setmodel', 3, [1, 1]);
  const fnSetSize = addBuiltin('setsize', 4, [1, 3, 3]);
  const fnFind = addBuiltin('find', 18, [1, 1, 1]);
  const fnPrecacheModel = addBuiltin('precache_model', 20, [1]);
  const fnLightStyle = addBuiltin('lightstyle', 35, [1, 1]);

  // Function-pointer globals for CALL instructions
  const gFnSetOrigin = allocInt(fnSetOrigin);
  const gFnSetModel = allocInt(fnSetModel);
  const gFnSetSize = allocInt(fnSetSize);
  const gFnFind = allocInt(fnFind);
  const gFnPrecacheModel = allocInt(fnPrecacheModel);
  const gFnLightStyle = allocInt(fnLightStyle);

  // Constants
  const c0 = allocFloat(0);
  const c1 = allocFloat(1);
  const c2 = allocFloat(2);
  const c3 = allocFloat(3);
  const c5 = allocFloat(5);
  const c100 = allocFloat(100);
  const c270 = allocFloat(270);
  const c512 = allocFloat(512);   // FL_ONGROUND
  const c4096 = allocFloat(4096); // FL_JUMPRELEASED & IT_AXE
  const cAxeItems = allocFloat(4096 | 8192); // IT_AXE | IT_ARMOR1 (AXE ONLY - NO OTHER WEAPONS!)
  const cNeg2000 = allocFloat(-2000);
  const cSwingStep = allocFloat(0.065);
  const cSwingCooldown = allocFloat(0.08);

  const cVecZero = allocVec(0, 0, 0);
  const cViewOfs = allocVec(0, 0, 22);
  const cPlayerMins = allocVec(-16, -16, -24);
  const cPlayerMaxs = allocVec(16, 16, 32);

  const sLightNormal = allocInt(internString('m'));
  const sLightTorchFlicker = allocInt(internString('mmnmmommommnonmmonqnmmo'));
  const sLightLavaPulse = allocInt(internString('jklmnopqrstuvwxyzyxwvutsrqponmlkj'));
  const sPlayerClass = allocInt(internString('player'));
  const sInfoPlayerStart = allocInt(internString('info_player_start'));
  const sPlayerModel = allocInt(internString('progs/player.mdl'));
  const sWeaponModel = allocInt(internString('progs/v_axe.mdl'));

  // Field-offset globals for ADDRESS / LOAD / FIND
  const fldClassname = allocInt(F.classname);
  const fldOrigin = allocInt(F.origin);
  const fldOriginZ = allocInt(F.origin_z);
  const fldAngles = allocInt(F.angles);
  const fldVelocity = allocInt(F.velocity);
  const fldVelocityZ = allocInt(F.velocity_z);
  const fldViewOfs = allocInt(F.view_ofs);
  const fldSolid = allocInt(F.solid);
  const fldMovetype = allocInt(F.movetype);
  const fldHealth = allocInt(F.health);
  const fldMaxHealth = allocInt(F.max_health);
  const fldArmor = allocInt(F.armorvalue);
  const fldAmmoShells = allocInt(F.ammo_shells);
  const fldAmmoNails = allocInt(F.ammo_nails);
  const fldAmmoRockets = allocInt(F.ammo_rockets);
  const fldCurrentAmmo = allocInt(F.currentammo);
  const fldItems = allocInt(F.items);
  const fldWeapon = allocInt(F.weapon);
  const fldWeaponModel = allocInt(F.weaponmodel);
  const fldWeaponFrame = allocInt(F.weaponframe);
  const fldLtime = allocInt(F.ltime);
  const fldTakedamage = allocInt(F.takedamage);
  const fldDeadflag = allocInt(F.deadflag);
  const fldFixangle = allocInt(F.fixangle);
  const fldFlags = allocInt(F.flags);
  const fldButton0 = allocInt(F.button0);
  const fldButton2 = allocInt(F.button2);

  // Scratch temporaries
  const tPtr = allocTemp(1);
  const tSpot = allocTemp(1);
  const tVec = allocTemp(3);
  const tF1 = allocTemp(1);
  const tF2 = allocTemp(1);

  // Helper emitters for setting fields on `self`
  const setSelfFloat = (fldGlobal: number, valGlobal: number) => {
    emit(OP.address, G.self, fldGlobal, tPtr);
    emit(OP.storep_f, valGlobal, tPtr, 0);
  };
  const setSelfString = (fldGlobal: number, strGlobal: number) => {
    emit(OP.address, G.self, fldGlobal, tPtr);
    emit(OP.storep_s, strGlobal, tPtr, 0);
  };
  const setSelfVec = (fldGlobal: number, vecGlobal: number) => {
    emit(OP.address, G.self, fldGlobal, tPtr);
    emit(OP.storep_v, vecGlobal, tPtr, 0);
  };

  // 1. noop()
  const fnNoop = addFunction('noop', () => {
    // empty
  });

  // 2. info_player_start() - keeps spawn marker entity alive in world
  addFunction('info_player_start', () => {
    // empty
  });

  // 3. worldspawn() - precache player & axe viewmodel + register moody ambient, torch flicker & lava pulse lightstyles
  addFunction('worldspawn', () => {
    emit(OP.store_s, sPlayerModel, G.parm0, 0);
    emit(OP.call1, gFnPrecacheModel, 0, 0);

    emit(OP.store_s, sWeaponModel, G.parm0, 0);
    emit(OP.call1, gFnPrecacheModel, 0, 0);

    emit(OP.store_f, c0, G.parm0, 0);
    emit(OP.store_s, sLightNormal, G.parm1, 0);
    emit(OP.call2, gFnLightStyle, 0, 0);

    emit(OP.store_f, c1, G.parm0, 0);
    emit(OP.store_s, sLightTorchFlicker, G.parm1, 0);
    emit(OP.call2, gFnLightStyle, 0, 0);

    emit(OP.store_f, c2, G.parm0, 0);
    emit(OP.store_s, sLightLavaPulse, G.parm1, 0);
    emit(OP.call2, gFnLightStyle, 0, 0);
  });

  // 4. PutClientInServer() - AXE ONLY (no firearms or ammo!)
  const fnPutClientInServer = addFunction('PutClientInServer', () => {
    setSelfString(fldClassname, sPlayerClass);
    setSelfString(fldWeaponModel, sWeaponModel);
    setSelfFloat(fldWeaponFrame, c0);
    setSelfFloat(fldLtime, c0);
    setSelfFloat(fldHealth, c100);
    setSelfFloat(fldMaxHealth, c100);
    setSelfFloat(fldArmor, c100);
    setSelfFloat(fldAmmoShells, c0);
    setSelfFloat(fldAmmoNails, c0);
    setSelfFloat(fldAmmoRockets, c0);
    setSelfFloat(fldCurrentAmmo, c0);
    setSelfFloat(fldItems, cAxeItems);
    setSelfFloat(fldWeapon, c4096);
    setSelfFloat(fldTakedamage, c0);
    setSelfFloat(fldDeadflag, c0);
    setSelfFloat(fldSolid, c3);    // SOLID_SLIDEBOX
    setSelfFloat(fldMovetype, c3); // MOVETYPE_WALK
    setSelfVec(fldViewOfs, cViewOfs);
    setSelfVec(fldVelocity, cVecZero);
    setSelfFloat(fldFlags, c4096); // FL_JUMPRELEASED

    // setmodel(self, "progs/player.mdl")
    emit(OP.store_ent, G.self, G.parm0, 0);
    emit(OP.store_s, sPlayerModel, G.parm1, 0);
    emit(OP.call2, gFnSetModel, 0, 0);

    // tSpot = find(world, classname, "info_player_start")
    emit(OP.store_ent, G.world, G.parm0, 0);
    emit(OP.store_fld, fldClassname, G.parm1, 0);
    emit(OP.store_s, sInfoPlayerStart, G.parm2, 0);
    emit(OP.call3, gFnFind, 0, 0);
    emit(OP.store_ent, G.ret, tSpot, 0);

    // If tSpot != 0, copy spot.origin and spot.angles
    const jzNoSpot = emit(OP.jz, tSpot, 0, 0);
    emit(OP.load_v, tSpot, fldOrigin, tVec);
    emit(OP.store_ent, G.self, G.parm0, 0);
    emit(OP.store_v, tVec, G.parm1, 0);
    emit(OP.call2, gFnSetOrigin, 0, 0);

    emit(OP.load_v, tSpot, fldAngles, tVec);
    setSelfVec(fldAngles, tVec);
    setSelfFloat(fldFixangle, c1);

    const afterSpot = statements.length;
    statements[jzNoSpot].b = afterSpot - jzNoSpot;

    // setsize(self, '-16 -16 -24', '16 16 32')
    emit(OP.store_ent, G.self, G.parm0, 0);
    emit(OP.store_v, cPlayerMins, G.parm1, 0);
    emit(OP.store_v, cPlayerMaxs, G.parm2, 0);
    emit(OP.call3, gFnSetSize, 0, 0);
  });

  // 5. PlayerPreThink() - authentic Quake 1 jump + void rescue
  const fnPlayerPreThink = addFunction('PlayerPreThink', () => {
    // Load self.button2 -> tF1
    emit(OP.load_f, G.self, fldButton2, tF1);
    const jnzJumpPressed = emit(OP.jnz, tF1, 0, 0);

    // Button not pressed: self.flags = self.flags | FL_JUMPRELEASED (4096)
    emit(OP.load_f, G.self, fldFlags, tF1);
    emit(OP.bitor, tF1, c4096, tF2);
    setSelfFloat(fldFlags, tF2);
    const jDoneJump = emit(OP.jz, c0, 0, 0); // unconditional jump since c0 == 0

    // Button pressed: check FL_ONGROUND (512) and FL_JUMPRELEASED (4096)
    const lblJumpPressed = statements.length;
    statements[jnzJumpPressed].b = lblJumpPressed - jnzJumpPressed;

    emit(OP.load_f, G.self, fldFlags, tF1);
    emit(OP.bitand, tF1, c512, tF2);
    const jzNotOnGround = emit(OP.jz, tF2, 0, 0);

    emit(OP.bitand, tF1, c4096, tF2);
    const jzNotReleased = emit(OP.jz, tF2, 0, 0);

    // Perform jump: clear FL_ONGROUND and FL_JUMPRELEASED, velocity.z += 270
    emit(OP.sub_f, tF1, c512, tF1);
    emit(OP.sub_f, tF1, c4096, tF1);
    setSelfFloat(fldFlags, tF1);

    emit(OP.load_f, G.self, fldVelocityZ, tF1);
    emit(OP.add_f, tF1, c270, tF2);
    setSelfFloat(fldVelocityZ, tF2);

    const lblAfterJump = statements.length;
    statements[jDoneJump].b = lblAfterJump - jDoneJump;
    statements[jzNotOnGround].b = lblAfterJump - jzNotOnGround;
    statements[jzNotReleased].b = lblAfterJump - jzNotReleased;

    // Void safety check: if self.origin_z < -2000, teleport back to info_player_start
    emit(OP.load_f, G.self, fldOriginZ, tF1);
    emit(OP.lt, tF1, cNeg2000, tF2);
    const jzSafe = emit(OP.jz, tF2, 0, 0);

    emit(OP.store_ent, G.world, G.parm0, 0);
    emit(OP.store_fld, fldClassname, G.parm1, 0);
    emit(OP.store_s, sInfoPlayerStart, G.parm2, 0);
    emit(OP.call3, gFnFind, 0, 0);
    emit(OP.store_ent, G.ret, tSpot, 0);
    const jzNoRescueSpot = emit(OP.jz, tSpot, 0, 0);
    emit(OP.load_v, tSpot, fldOrigin, tVec);
    emit(OP.store_ent, G.self, G.parm0, 0);
    emit(OP.store_v, tVec, G.parm1, 0);
    emit(OP.call2, gFnSetOrigin, 0, 0);
    setSelfVec(fldVelocity, cVecZero);

    const lblEnd = statements.length;
    statements[jzSafe].b = lblEnd - jzSafe;
    statements[jzNoRescueSpot].b = lblEnd - jzNoRescueSpot;

    // Axe chop swing state machine driven by button0 (6 frames: 0=idle, 1..5=swing)
    emit(OP.load_f, G.self, fldLtime, tF1);
    emit(OP.ge, G.time, tF1, tF2);
    const jzSwingWait = emit(OP.jz, tF2, 0, 0);

    emit(OP.load_f, G.self, fldWeaponFrame, tF1);
    const jnzSwinging = emit(OP.jnz, tF1, 0, 0);

    // Idle: start swing when button0 is pressed
    emit(OP.load_f, G.self, fldButton0, tF2);
    const jzNoAttack = emit(OP.jz, tF2, 0, 0);
    setSelfFloat(fldWeaponFrame, c1);
    emit(OP.add_f, G.time, cSwingStep, tF2);
    setSelfFloat(fldLtime, tF2);
    const jDoneSwing1 = emit(OP.jz, c0, 0, 0);

    // Active swing: advance frame 1..5 -> back to 0
    const lblSwinging = statements.length;
    statements[jnzSwinging].b = lblSwinging - jnzSwinging;
    emit(OP.add_f, tF1, c1, tF1);
    emit(OP.gt, tF1, c5, tF2);
    const jnzFinishSwing = emit(OP.jnz, tF2, 0, 0);

    setSelfFloat(fldWeaponFrame, tF1);
    emit(OP.add_f, G.time, cSwingStep, tF2);
    setSelfFloat(fldLtime, tF2);
    const jDoneSwing2 = emit(OP.jz, c0, 0, 0);

    const lblFinishSwing = statements.length;
    statements[jnzFinishSwing].b = lblFinishSwing - jnzFinishSwing;
    setSelfFloat(fldWeaponFrame, c0);
    emit(OP.add_f, G.time, cSwingCooldown, tF2);
    setSelfFloat(fldLtime, tF2);

    const lblSwingEnd = statements.length;
    statements[jzSwingWait].b = lblSwingEnd - jzSwingWait;
    statements[jzNoAttack].b = lblSwingEnd - jzNoAttack;
    statements[jDoneSwing1].b = lblSwingEnd - jDoneSwing1;
    statements[jDoneSwing2].b = lblSwingEnd - jDoneSwing2;
  });

  // Wire required Quake global function pointers
  globalsI32[G.main] = fnNoop;
  globalsI32[G.StartFrame] = fnNoop;
  globalsI32[G.PlayerPreThink] = fnPlayerPreThink;
  globalsI32[G.PlayerPostThink] = fnNoop;
  globalsI32[G.ClientKill] = fnNoop;
  globalsI32[G.ClientConnect] = fnNoop;
  globalsI32[G.PutClientInServer] = fnPutClientInServer;
  globalsI32[G.ClientDisconnect] = fnNoop;
  globalsI32[G.SetNewParms] = fnNoop;
  globalsI32[G.SetChangeParms] = fnNoop;

  // Globaldefs (minimal required entries)
  const globalDefs: Def[] = [
    { type: EV.void, ofs: 0, name: 0 },
    { type: EV.entity, ofs: G.self, name: internString('self') },
    { type: EV.entity, ofs: G.other, name: internString('other') },
    { type: EV.entity, ofs: G.world, name: internString('world') },
    { type: EV.float, ofs: G.time, name: internString('time') },
    { type: EV.float, ofs: G.frametime, name: internString('frametime') },
    { type: EV.string, ofs: G.mapname, name: internString('mapname') },
  ];

  // Fielddefs so ED.ParseEdict can parse BSP entity key/values cleanly
  const fieldDefs: Def[] = [
    { type: EV.void, ofs: 0, name: 0 },
    { type: EV.float, ofs: F.modelindex, name: internString('modelindex') },
    { type: EV.vector, ofs: F.absmin, name: internString('absmin') },
    { type: EV.vector, ofs: F.absmax, name: internString('absmax') },
    { type: EV.float, ofs: F.ltime, name: internString('ltime') },
    { type: EV.float, ofs: F.movetype, name: internString('movetype') },
    { type: EV.float, ofs: F.solid, name: internString('solid') },
    { type: EV.vector, ofs: F.origin, name: internString('origin') },
    { type: EV.vector, ofs: F.oldorigin, name: internString('oldorigin') },
    { type: EV.vector, ofs: F.velocity, name: internString('velocity') },
    { type: EV.vector, ofs: F.angles, name: internString('angles') },
    { type: EV.vector, ofs: F.avelocity, name: internString('avelocity') },
    { type: EV.vector, ofs: F.punchangle, name: internString('punchangle') },
    { type: EV.string, ofs: F.classname, name: internString('classname') },
    { type: EV.string, ofs: F.model, name: internString('model') },
    { type: EV.float, ofs: F.frame, name: internString('frame') },
    { type: EV.float, ofs: F.skin, name: internString('skin') },
    { type: EV.float, ofs: F.effects, name: internString('effects') },
    { type: EV.vector, ofs: F.mins, name: internString('mins') },
    { type: EV.vector, ofs: F.maxs, name: internString('maxs') },
    { type: EV.vector, ofs: F.size, name: internString('size') },
    { type: EV.float, ofs: F.health, name: internString('health') },
    { type: EV.float, ofs: F.frags, name: internString('frags') },
    { type: EV.float, ofs: F.weapon, name: internString('weapon') },
    { type: EV.string, ofs: F.weaponmodel, name: internString('weaponmodel') },
    { type: EV.float, ofs: F.weaponframe, name: internString('weaponframe') },
    { type: EV.float, ofs: F.currentammo, name: internString('currentammo') },
    { type: EV.float, ofs: F.ammo_shells, name: internString('ammo_shells') },
    { type: EV.float, ofs: F.ammo_nails, name: internString('ammo_nails') },
    { type: EV.float, ofs: F.ammo_rockets, name: internString('ammo_rockets') },
    { type: EV.float, ofs: F.ammo_cells, name: internString('ammo_cells') },
    { type: EV.float, ofs: F.items, name: internString('items') },
    { type: EV.float, ofs: F.takedamage, name: internString('takedamage') },
    { type: EV.float, ofs: F.deadflag, name: internString('deadflag') },
    { type: EV.vector, ofs: F.view_ofs, name: internString('view_ofs') },
    { type: EV.float, ofs: F.button0, name: internString('button0') },
    { type: EV.float, ofs: F.button1, name: internString('button1') },
    { type: EV.float, ofs: F.button2, name: internString('button2') },
    { type: EV.float, ofs: F.impulse, name: internString('impulse') },
    { type: EV.float, ofs: F.fixangle, name: internString('fixangle') },
    { type: EV.vector, ofs: F.v_angle, name: internString('v_angle') },
    { type: EV.string, ofs: F.netname, name: internString('netname') },
    { type: EV.float, ofs: F.flags, name: internString('flags') },
    { type: EV.float, ofs: F.max_health, name: internString('max_health') },
    { type: EV.float, ofs: F.armorvalue, name: internString('armorvalue') },
    { type: EV.float, ofs: F.waterlevel, name: internString('waterlevel') },
    { type: EV.float, ofs: F.watertype, name: internString('watertype') },
    { type: EV.float, ofs: F.spawnflags, name: internString('spawnflags') },
    { type: EV.string, ofs: F.target, name: internString('target') },
    { type: EV.string, ofs: F.targetname, name: internString('targetname') },
    { type: EV.string, ofs: F.message, name: internString('message') },
    { type: EV.float, ofs: F.sounds, name: internString('sounds') },
    { type: EV.float, ofs: F.gravity, name: internString('gravity') },
  ];

  // Pad strings to 4-byte boundary
  while (stringBytes.length % 4 !== 0) stringBytes.push(0);

  const numGlobals = nextGlobal;
  const headerSize = 60;
  const statementsOfs = headerSize;
  const statementsBytes = statements.length * 8;
  const globalDefsOfs = statementsOfs + statementsBytes;
  const globalDefsBytes = globalDefs.length * 8;
  const fieldDefsOfs = globalDefsOfs + globalDefsBytes;
  const fieldDefsBytes = fieldDefs.length * 8;
  const functionsOfs = fieldDefsOfs + fieldDefsBytes;
  const functionsBytes = functions.length * 36;
  const stringsOfs = functionsOfs + functionsBytes;
  const stringsBytes = stringBytes.length;
  const globalsOfs = stringsOfs + stringsBytes;
  const globalsBytes = numGlobals * 4;
  const totalBytes = globalsOfs + globalsBytes;

  const out = new ArrayBuffer(totalBytes);
  const view = new DataView(out);
  const u8 = new Uint8Array(out);

  // Header
  view.setUint32(0, PR_VERSION, true);
  view.setUint32(4, PR_PROGHEADER_CRC, true);
  view.setUint32(8, statementsOfs, true);
  view.setUint32(12, statements.length, true);
  view.setUint32(16, globalDefsOfs, true);
  view.setUint32(20, globalDefs.length, true);
  view.setUint32(24, fieldDefsOfs, true);
  view.setUint32(28, fieldDefs.length, true);
  view.setUint32(32, functionsOfs, true);
  view.setUint32(36, functions.length, true);
  view.setUint32(40, stringsOfs, true);
  view.setUint32(44, stringBytes.length, true);
  view.setUint32(48, globalsOfs, true);
  view.setUint32(52, numGlobals, true);
  view.setUint32(56, ENTITY_FIELDS, true);

  // Statements
  let p = statementsOfs;
  for (const st of statements) {
    view.setUint16(p, st.op, true);
    view.setInt16(p + 2, st.a, true);
    view.setInt16(p + 4, st.b, true);
    view.setInt16(p + 6, st.c, true);
    p += 8;
  }

  // Globaldefs
  p = globalDefsOfs;
  for (const gd of globalDefs) {
    view.setUint16(p, gd.type, true);
    view.setUint16(p + 2, gd.ofs, true);
    view.setUint32(p + 4, gd.name, true);
    p += 8;
  }

  // Fielddefs
  p = fieldDefsOfs;
  for (const fd of fieldDefs) {
    view.setUint16(p, fd.type, true);
    view.setUint16(p + 2, fd.ofs, true);
    view.setUint32(p + 4, fd.name, true);
    p += 8;
  }

  // Functions
  p = functionsOfs;
  for (const fn of functions) {
    view.setInt32(p, fn.firstStatement, true);
    view.setUint32(p + 4, fn.parmStart, true);
    view.setUint32(p + 8, fn.locals, true);
    view.setUint32(p + 12, 0, true); // profile
    view.setUint32(p + 16, fn.name, true);
    view.setUint32(p + 20, fn.file, true);
    view.setUint32(p + 24, fn.numParms, true);
    for (let i = 0; i < 8; i++) {
      view.setUint8(p + 28 + i, fn.parmSize[i] || 0);
    }
    p += 36;
  }

  // Strings
  u8.set(stringBytes, stringsOfs);

  // Globals
  p = globalsOfs;
  for (let i = 0; i < numGlobals; i++) {
    view.setInt32(p, globalsI32[i], true);
    p += 4;
  }

  return out;
}
