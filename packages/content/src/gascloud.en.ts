// English text for gas clouds. ref: src/region.c make_gas_cloud(), inside_gas_cloud(),
// run_regions(), region_safety(); src/mkmaze.c fumaroles(); src/hack.c avoid_trap_andor_region();
// src/invent.c look_here(); include/defsym.h S_poisoncloud, S_cloud
export const gascloudMessagesEn: Record<string, string> = {
  'nh:poison_cloud': 'poison cloud',
  'nh:vapor_cloud': 'cloud',
  'gascloud.enveloped_gas': 'You are enveloped in a cloud of noxious gas!',
  'gascloud.enveloped_steam': 'You are enveloped in a cloud of steam!',
  'gascloud.eyes_sting': 'Your eyes sting.',
  'gascloud.burning_lungs': 'Something is burning your lungs!',
  'gascloud.cough_blood': 'You cough and spit blood!',
  'gascloud.cough': 'You cough!',
  'gascloud.mon_coughs': '{mon|The} coughs!',
  'gascloud.fltxt': 'gas cloud',
  'killer.gas_cloud': 'a gas cloud',
  'gascloud.dissipates_around': 'The gas cloud around you dissipates.',
  'gascloud.see_dissipate': 'You see a gas cloud dissipate.',
  'gascloud.see_dissipate_some': 'You see some gas clouds dissipate.',
  // fumaroles() (Norep, Deaf-aware)
  'gascloud.whoosh': 'You hear a whoosh!',
  'gascloud.whoosh_loud': 'You hear a loud whoosh!',
  // prayer
  'gascloud.able_to_breathe': 'You feel able to breathe.',
  'gascloud.enveloping_dissipates': 'The gas cloud enveloping you dissipates.',
  'gascloud.has_dissipated': 'The gas cloud has dissipated.',
  // walking in (paranoid_confirm:trap)
  'gascloud.confirm': 'Step into that {kind} cloud?',
  'gascloud.confirm_float': 'Float into that {kind} cloud?',
  'gascloud.confirm_fly': 'Fly into that {kind} cloud?',
  'gascloud.kind.poison': 'poison gas',
  'gascloud.kind.vapor': 'vapor',
  // look_here()
  'gascloud.look.poison': 'a poison gas cloud',
  'gascloud.look.vapor': 'a vapor cloud',
  'look.region': 'There is {region} here.',
  'look.region_trap': 'There is {region} and {trap|an} here.',
};
