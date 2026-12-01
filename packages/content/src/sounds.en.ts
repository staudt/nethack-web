// English text for the level's sounds. ref: src/sounds.c dosounds() and its *_mon_sound() helpers
export const soundsMessagesEn: Record<string, string> = {
  // fountain_msg[]
  'sound.fountain.0': 'bubbling water.',
  'sound.fountain.1': 'water falling on coins.',
  'sound.fountain.2': 'the splashing of a naiad.',
  'sound.fountain.3': 'a soda fountain!',
  // sink_msg[]
  'sound.sink.0': 'a slow drip.',
  'sound.sink.1': 'a gurgling noise.',
  'sound.sink.2': 'dishes being washed!',
  // throne_mon_sound()
  'sound.court.0': 'the tones of courtly conversation.',
  'sound.court.1': 'a sceptre pounded in judgment.',
  'sound.court.2': 'Someone shouts "Off with her head!"',
  'sound.court.2.m': 'Someone shouts "Off with his head!"',
  'sound.court.3': "Queen Beruthiel's cats!",
  // swamp_msg[]
  'sound.swamp.0': 'You hear mosquitoes!',
  'sound.swamp.1': 'You smell marsh gas!',
  'sound.swamp.2': 'You hear Donald Duck!',
  // the vault
  'sound.vault.counting': 'someone counting gold coins.',
  'sound.vault.quarterback': 'the quarterback calling the play.',
  'sound.vault.searching': 'someone searching.',
  'sound.vault.footsteps': 'the footsteps of a guard on patrol.',
  'sound.vault.scrooge': 'Ebenezer Scrooge!',
  // beehive_mon_sound()
  'sound.beehive.0': 'a low buzzing.',
  'sound.beehive.1': 'an angry drone.',
  'sound.beehive.2': 'bees in your (nonexistent) bonnet!',
  'sound.beehive.2.helm': 'bees in your bonnet!',
  // morgue_mon_sound()
  'sound.morgue.0': 'You suddenly realize it is unnaturally quiet.',
  'sound.morgue.1': 'The hair on the back of your neck stands up.',
  'sound.morgue.2': 'The hair on your head seems to stand up.',
  // barracks_msg[]
  'sound.barracks.0': 'blades being honed.',
  'sound.barracks.1': 'loud snoring.',
  'sound.barracks.2': 'dice being thrown.',
  'sound.barracks.3': 'General MacArthur!',
  // zoo_mon_sound()
  'sound.zoo.0': 'a sound reminiscent of an elephant stepping on a peanut.',
  'sound.zoo.1': 'a sound reminiscent of a seal barking.',
  'sound.zoo.2': 'Doctor Dolittle!',
  // shop_msg[]
  'sound.shop.0': 'someone cursing shoplifters.',
  'sound.shop.1': 'the chime of a cash register.',
  'sound.shop.2': 'Neiman and Marcus arguing!',
  // temple_priest_sound()
  'sound.temple.0': 'someone praising {god}.',
  'sound.temple.1': 'someone beseeching {god}.',
  'sound.temple.2': 'an animal carcass being offered in sacrifice.',
  'sound.temple.3': 'a strident plea for donations.',
  // oracle_sound()
  'sound.oracle.0': 'a strange wind.',
  'sound.oracle.1': 'convulsive ravings.',
  'sound.oracle.2': 'snoring snakes.',
  'sound.oracle.3': 'someone say "No more woodchucks!"',
  'sound.oracle.4': 'a loud ZOT!',
};
