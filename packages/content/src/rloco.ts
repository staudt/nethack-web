// Teleporting an object: the wand's beam sends floor objects to random spots of the level, and
// objects arriving from another level (objmigrate.ts) land at one. Above flooreffects.ts and the
// shop code (a boulder fills a pit it lands on; shop goods leaving the shop are stolen), which
// trap.ts cannot import. ref: src/teleport.c rloco(); src/dokick.c obj_delivery()
import { getPlayer, inRooms, type Ctx, type Entity, type ModApi } from '@nh/core';
import { costlySpot, isShopType } from './eshk';
import { flooreffects } from './flooreffects';
import { placeObject } from './items';
import { breaktest } from './material';
import { objDelivery } from './objmigrate';
import { isRiderCorpse, reviveCorpseLate } from './rider';
import { addtobill, costlyAdjacent, findObjowner, stolenValue, subfrombill } from './shk';
import { rlocoPos } from './teleport';

/**
 * A floor object of the hero's level teleports to a random spot (rlocoPos()). A boulder landing
 * on a pit or hole fills it (flooreffects()); shop goods leaving the shop floor are stolen unless
 * she is in the shop and they land in it (unpaid ones come off her bill) or on its boundary (they
 * go on her bill). False when the object was used up on landing.
 * A Rider's corpse revives instead. An object with no place (arriving from another level: C's
 * `ox == 0`) lands on the hero's level, outside the Wizard's Tower, with no billing.
 * ref: src/teleport.c rloco() (no trap-door falls: no `dndest` region)
 */
export function rloco(ctx: Ctx, obj: Entity): boolean {
  const p = obj.c.pos;
  const it = obj.c.item;
  const level = ctx.state.levels[p?.level ?? ctx.state.currentLevel];
  const hp = getPlayer(ctx.state).c.pos;
  if (!it || !level || !hp) return false;
  // a Rider's corpse revives instead
  if (p && isRiderCorpse(obj) && reviveCorpseLate(ctx, obj)) return false;
  const otx = p?.x ?? 0;
  const oty = p?.y ?? 0;
  delete obj.c.pos; // obj_extract_self()
  const to = rlocoPos(ctx, level, { x: otx, y: oty });
  if (flooreffects(ctx, obj, to.x, to.y, 'fall')) return false;
  // (otx == 0 && oty == 0: "fell through a trap door; no update of old loc needed")
  const shkp = p ? findObjowner(ctx, obj, otx, oty) : null;
  const objinshop = shkp !== null && costlySpot(ctx, otx, oty);
  const onboundary = shkp !== null && costlyAdjacent(ctx, shkp, otx, oty);
  if (shkp !== null && (objinshop || (it.unpaid && onboundary))) {
    const h = inRooms(level, hp.x, hp.y).find((r) => isShopType(level.rooms[r]?.type));
    const oo = inRooms(level, otx, oty)[0];
    const sp = ctx.state.entities[String(shkp)]?.c.pos;
    const hinshop = h !== undefined && !!sp && inRooms(level, sp.x, sp.y).includes(h);
    const sameRoom = oo !== undefined && inRooms(level, to.x, to.y).includes(oo);
    if (hinshop && costlySpot(ctx, to.x, to.y) && sameRoom) {
      if (it.unpaid) subfrombill(ctx, obj, shkp);
    } else if (hinshop && costlyAdjacent(ctx, shkp, to.x, to.y) && sameRoom) {
      if (!it.unpaid) addtobill(ctx, obj, false, false, false);
    } else stolenValue(ctx, obj, otx, oty, false, false);
  }
  placeObject(ctx, obj.id, level.id, to.x, to.y);
  return true;
}

/**
 * On the hero's arrival on a level, the objects that left for it from elsewhere land at random
 * spots ("assume it broke before player arrived, no messages": a breakable one that lands is
 * gone). Registered after leaving the old level's shops and before the pets follow her, as
 * goto_level() calls obj_delivery() before losedogs(). ref: src/do.c goto_level();
 * src/dokick.c obj_delivery() (MIGR_RANDOM)
 */
export function registerObjDelivery(api: ModApi): void {
  api.on('levelChange', (ctx, change) => {
    if (change.from === null) return;
    objDelivery(ctx, change.to, (c, obj) => {
      if (rloco(c, obj) && breaktest(c, obj)) c.remove(obj.id);
    });
  });
}
