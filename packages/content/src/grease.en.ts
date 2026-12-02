// English text for applying a can of grease and for greased objects. ref: src/apply.c
// use_grease(); src/sit.c special_throne_effect(); src/dothrow.c, src/mthrowu.c (a greased
// missile slips); src/dokick.c (a greased object slides off the foot); src/steed.c (a greased
// saddle)
export const greaseMessagesEn: Record<string, string> = {
  // ref: src/iactions.c itemactions() "Use the can to grease an item"
  'action.nh:apply.grease': 'Use the can to grease an item',
  // getobj("grease", grease_ok, GETOBJ_PROMPT)
  'grease.what': 'What do you want to grease?',
  'grease.menu_fingers': '- - your fingers',
  'grease.empty': '{item|The} is empty.',
  'grease.seems_empty': '{item|The} seems to be empty.',
  'grease.cover': 'You cover {item} with a thick layer of grease.',
  'grease.gets_on': 'Some of the grease gets all over your {fingers}.',
  'grease.coat': 'You coat your {fingers} with grease.',
};
