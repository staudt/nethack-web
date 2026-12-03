// English text for the 3.6 tribute (the novel and Death's quotes; the passages themselves are
// data, tributetxt.ts) and for leashed pets holding her back. ref: src/files.c read_tribute();
// src/sounds.c domonnoise() (MS_RIDER); src/do_name.c do_oname(); src/do.c dodown(), doup();
// src/trap.c fall_through(); src/dig.c digactualhole(); src/apply.c mleashed_next2u()
export const tributeMessagesEn: Record<string, string> = {
  'tribute.title': '',
  'tribute.line': '{line}',
  'tribute.foreign': 'It seems to be an incomprehensible foreign translation of "{title}"!',
  // Death talks in capital letters and without quotation marks
  'chat.rider.novel': 'AH, SO YOU HAVE A COPY OF /{title}/.',
  'chat.rider.novel_misquoted':
    'AH, SO YOU HAVE A COPY OF /{title}/.  I MAY HAVE BEEN MISQUOTED THERE.',
  'chat.rider.quote': '{quote}',
  'name.novel_published': 'Your {item} already has a published name.',
  // next_to_u()
  'leash.held_back': 'You are held back by your pet!',
  'leash.jerked_back': 'You are jerked back by your pet!',
  'leash.slack_the': 'You feel the leash go slack.',
  'leash.slack_a': 'You feel a leash go slack.',
};
