// English text for bones: the dead hero's rising and her headstone.
// ref: src/end.c really_done() ("Your %s as %s...", make_grave()'s "%s, " + formatkiller())
export const bonesMessagesEn: Record<string, string> = {
  'bones.body_rises': 'Your body rises from the dead as {mon|an}...',
  'bones.revenant_persists': 'Your revenant persists as {mon|an}...',
  // the headstone of her grave: "Brunhilde, killed by a jackal"
  'bones.grave': '{name}, {killer}',
  // formatkiller()'s KILLED_BY_AN killer ("a jackal") and its NO_KILLER_PREFIX text
  'bones.an': '{what|an}',
  'bones.text': '{text}',
};
