// English text for the Watch. ref: src/mon.c angry_guards(), peacefuls_respond();
// src/monmove.c watch_on_duty(), mon_yells(); src/dokick.c watchman_thief_arrest(),
// watchman_door_damage(); src/fountain.c watchman_warn_fountain()
export const watchMessagesEn: Record<string, string> = {
  'watch.yells': '{mon|An} yells:',
  // a deaf hero sees it (ref: src/monmove.c mon_yells(); src/fountain.c watchman_warn_fountain())
  'watch.angrily_waves': '{mon|An} angrily waves {his} arms!',
  'watch.angrily_shakes': '{mon|An} angrily shakes {his} head!',
  'watch.earnestly_waves': '{mon|An} earnestly waves {his} arms!',
  'watch.earnestly_shakes': '{mon|An} earnestly shakes {his} head!',
  'watch.someone_yells': 'someone yell:',
  'watch.stop_fountain': '"Hey, stop using that fountain!"',
  'watch.stop_damaging_door': '"Hey, stop damaging that door!"',
  'watch.stop_damaging_wall': '"Hey, stop damaging that wall!"',
  'watch.stop_damaging_tree': '"Hey, stop damaging that tree!"',
  'watch.stop_damaging_fountain': '"Hey, stop damaging that fountain!"',
  'watch.halt_vandal': '"Halt, vandal!  You\'re under arrest!"',
  'watch.halt_thief': '"Halt, thief!  You\'re under arrest!"',
  'watch.stop_picking': '"Hey, stop picking that lock!"',
  'watch.halt_arrest': '"Halt!  You\'re under arrest!"',
  'watch.guard_wakes': 'The guard wakes up.',
  'watch.guards_wake': 'The guards wake up.',
  'watch.guard_angry': 'The guard gets angry!',
  'watch.guards_angry': 'The guards get angry!',
  'watch.guard_approaching': 'An angry guard is approaching!',
  'watch.guards_approaching': 'Angry guards are approaching!',
  'watch.whistle': "the shrill sound of a guard's whistle.",
  'watch.whistles': "the shrill sound of guards' whistles.",
};
