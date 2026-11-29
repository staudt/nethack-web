// m25 step 6: monster names (given names, priests' and minions' names, #name on a monster).
// ref: src/do_name.c x_monnam(), do_mgivenname(), alreadynamed(); src/priest.c priestname();
// src/pray.c hallu_gods[]; src/mplayer.c get_mplname(); src/apply.c beautiful()

/** priestname()'s adjective sets, in C's order ("invisible renegade guardian"). */
const ADJS: Record<string, string> = {};
for (const inv of ['', 'invisible'])
  for (const ren of ['', 'renegade'])
    for (const third of ['', 'high', 'grand', 'guardian']) {
      const words = [inv, ren, third].filter((w) => w !== '');
      if (words.length) ADJS[`priest.adjs.${words.join('_')}`] = `${words.join(' ')} `;
    }

const HALLU_GODS = [
  'the Flying Spaghetti Monster', // Church of the FSM
  'Eris', // Discordianism
  'the Martians', // every science fiction ever
  'Xom', // Crawl
  'AnDoR dRaKoN', // ADOM
  'the Central Bank of Yendor', // economics
  'Tooth Fairy', // real world(?)
  'Om', // Discworld
  'Yawgmoth', // Magic: the Gathering
  'Morgoth', // LoTR
  'Cthulhu', // Lovecraft
  'the Ori', // Stargate
  'destiny', // why not?
  'your Friend the Computer', // Paranoia
];

export const mnameMessagesEn: Record<string, string> = {
  // priestname(): "invisible renegade Angel of Set", "high priest" (no god from afar)
  'priest.name': '{adj}{what} of {god}',
  'priest.name_nogod': '{adj}{what}',
  'priest.what.priest': 'priest',
  'priest.what.priestess': 'priestess',
  'priest.what.poohbah': 'poohbah',
  ...ADJS,
  ...Object.fromEntries(HALLU_GODS.map((g, i) => [`god.hallu.${String(i)}`, g])),
  // x_monnam(): a named ghost is "Gregory's ghost"
  'mname.ghost': '{name|s} ghost',
  // get_mplname(): "Mike the Champion"
  'mplayer.name': '{name} the {rank}',
  // #name: the monster entry and do_mgivenname()
  'call.what.monster': 'a monster',
  'call.what.level': 'record an annotation for the current level',
  'action.nh:mname': 'Name {mon|the}',
  'action.nh:mname.rename': 'Rename {mon|the}',
  'mname.hallu': 'You would never recognize it anyway.',
  'mname.pick': 'Pick the monster you want to name.',
  'mname.self': 'This {adj} creature is called {name} and cannot be renamed.',
  'mname.none': 'I see no monster there.',
  'mname.prompt': 'What do you want to call {mon|the}?',
  'mname.keep_name': '{mon|The} would rather keep {his} existing name.',
  'mname.keep_title': '{mon|The} would rather keep {his} existing title.',
  'mname.already': '{he|C} is already called {mon|the}.',
  'mname.already_rider': '{mon|The} is already called that.',
  'mname.jubilex': "{mon|The} doesn't like being called {name}.",
  'mname.uniq': "{mon|The} doesn't like being called names!",
  'mname.shk': '"I\'m {shk}, not {name}."',
  'mname.refuse': '{mon|The} will not accept the name {name}.',
  // beautiful()
  'beautiful.sublime': 'sublime',
  'beautiful.splendorous': 'splendorous',
  'beautiful.beautiful': 'beautiful',
  'beautiful.handsome': 'handsome',
  'beautiful.winsome': 'winsome',
  'beautiful.amiable': 'amiable',
  'beautiful.cute': 'cute',
  'beautiful.plain': 'plain',
  'beautiful.homely': 'homely',
  'beautiful.ugly': 'ugly',
  'beautiful.hideous': 'hideous',
};
