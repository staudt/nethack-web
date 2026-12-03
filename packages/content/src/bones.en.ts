// English text for bones: the dead hero's rising, her headstone, her ghost's and risen self's
// names as killers, the familiar level and her bow picked up again.
// ref: src/end.c really_done() ("Your %s as %s...", make_grave()'s "%s, " + formatkiller()),
// done_in_by(); src/do.c familiar_level_msg(); src/bones.c fix_ghostly_obj()
export const bonesMessagesEn: Record<string, string> = {
  'bones.body_rises': 'Your body rises from the dead as {mon|an}...',
  'bones.revenant_persists': 'Your revenant persists as {mon|an}...',
  // the headstone of her grave: "Brunhilde, killed by a jackal"
  'bones.grave': '{name}, {killer}',
  // formatkiller()'s KILLED_BY_AN killer ("a jackal") and its NO_KILLER_PREFIX text
  'bones.an': '{what|an}',
  'bones.text': '{text}',
  // done_in_by(): "killed by the ghost of Brunhilde", "killed by a human zombie of Brunhilde"
  'killer.ghost_of': 'the ghost of {what}',
  'killer.ebones_of': '{what}',
  'bones.mon_of': '{mon|an} of {name}',
  // m32: done_in_by()'s "killed by a newt called Fred"
  'killer.called': '{what}',
  'bones.mon_called': '{mon|an} called {name}',
  // ref: src/do.c familiar_level_msg() (looks/seems: blind or not)
  'bones.familiar.deja_vu': 'You have a sense of deja vu.',
  'bones.familiar.been_here': "You feel like you've been here before.",
  'bones.familiar.place': 'This place {looks} familiar...',
  'bones.familiar.halu_different': 'Whoa!  Everything {looks} different.',
  'bones.familiar.halu_twisty': 'You are surrounded by twisty little passages, all alike.',
  'bones.familiar.halu_conan': "Gee, this {looks} like uncle Conan's place...",
  'bones.familiar.looks': 'looks',
  'bones.familiar.seems': 'seems',
  // ref: src/bones.c fix_ghostly_obj() (URIGHTY ? "right" : "left")
  'bones.adjust': 'You make adjustments to {item|the} to suit your right hand.',
  'bones.adjust_left': 'You make adjustments to {item|the} to suit your left hand.',
};
