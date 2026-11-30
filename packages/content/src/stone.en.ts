// English text for rubbing on a gray stone. ref: src/apply.c use_stone()
export const stoneMessagesEn: Record<string, string> = {
  // getobj() "rub on the stone%s"
  'stone.what': 'What do you want to rub on the stone?',
  'stone.what.pl': 'What do you want to rub on the stones?',
  'stone.itself': "You can't rub {item|the} on itself.",
  // a cursed touchstone
  'stone.feel_shatter': 'You feel something shatter.',
  'stone.pretty_shards': 'Oh, wow, look at the pretty shards.',
  'stone.shatters': 'A sharp crack shatters {item|the}.',
  'stone.shatters_one': 'A sharp crack shatters one of {item|the}.',
  'stone.scritch': '"scritch, scritch"',
  'stone.fractals': 'Oh wow, man: Fractals!',
  'stone.polished': '{item|The} looks a little more polished now.',
  'stone.polished.pl': '{item|The} look a little more polished now.',
  'stone.wetstone': 'You must think this is a wetstone, do you?',
  'stone.wetter': '{item|The} is a little wetter now.',
  'stone.wetter.pl': '{item|The} are a little wetter now.',
  'stone.scratch': 'You make scratch marks on the stone.',
  'stone.scratch.pl': 'You make scratch marks on the stones.',
  'stone.scratch_color': 'You make {color} scratch marks on the stone.',
  'stone.scratch_color.pl': 'You make {color} scratch marks on the stones.',
  'stone.streaks': 'You see {color} streaks on the stone.',
  'stone.streaks.pl': 'You see {color} streaks on the stones.',
  // the streak colours of materials (the others are c_obj_colors[]: ctrap.color.*)
  'stone.color.waxy': 'waxy',
  'stone.color.wooden': 'wooden',
  'stone.color.golden': 'golden',
  'stone.color.silvery': 'silvery',
};
