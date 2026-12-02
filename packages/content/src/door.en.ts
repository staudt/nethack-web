// English text for doors opened, bumped and closed, the stairs fall and the low-hit-point wail.
// ref: src/lock.c doopen_indir(), obstructed(), doclose(); src/hack.c test_move(), maybe_wail();
// src/do.c goto_level()
export const doorMessagesEn: Record<string, string> = {
  'action.nh:close': 'Close a door',
  'door.close_direction': 'In what direction?',
  'door.dir.self': 'here',
  'door.resists': 'The door resists!',
  'door.too_small_open': "You're too small to pull the door open.",
  'door.too_small_close': "You're too small to push the door closed.",
  'door.bump': 'Ouch!  You bump into a door.',
  'door.cant_lead': "You can't lead {steed} through that closed door.",
  'door.close_nohands': "You can't close anything -- you have no hands!",
  'door.in_the_way': 'You are in the way!',
  'door.db_no_open': 'There is no obvious way to open the drawbridge.',
  'door.db_open': 'The drawbridge is already open.',
  'door.db_closed': 'The drawbridge is already closed.',
  'door.db_no_close': 'There is no obvious way to close the drawbridge.',
  'door.lootable': 'Seems like something lootable over there.',
  'door.lootable_feel': 'Feels like something lootable over there.',
  'door.none_feel': 'You feel no door there.',
  'door.blocks': '{mon|The} blocks the way!',
  'door.tail_blocks': '{mon|The_s} tail blocks the way!',
  'door.something_in_way': "Something's in the way.",
  'door.already_closed': 'This door is already closed.',
  'door.closes': 'The door closes.',

  'stairs.fly_down': 'You fly down the stairs.',
  'stairs.fly_down_ladder': 'You fly down along the ladder.',
  'killer.stairs_tumble': 'tumbling down a flight of stairs',
  'killer.ladder_fall': 'falling off a ladder',

  'wail.elf': 'Elf',
  'wail.about_to_die': '{who} is about to die.',
  'wail.powers_lost': '{who}, all your powers will be lost...',
  'wail.life_force': '{who}, your life force is running out.',
  'wail.banshee': 'the wailing of the Banshee...',
  'wail.cwnannwn': 'the howling of the CwnAnnwn...',
};
