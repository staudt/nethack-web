// English messages for gods and altars (ref: src/pray.c altar_wrath(), src/do.c doaltarobj(),
// src/invent.c dfeature_at(), src/insight.c align_str(), src/dokick.c)
export const alignMessagesEn: Record<string, string> = {
  'align.lawful': 'lawful',
  'align.neutral': 'neutral',
  'align.chaotic': 'chaotic',
  'align.unaligned': 'unaligned',
  // ref: src/pray.c align_gtitle()
  'align.god': 'god',
  'align.goddess': 'goddess',
  'look.altar': 'altar to {god} ({align})',
  'look.high_altar': 'high altar to {god} ({align})',
  'altar.flash': 'There is {color|an} flash as {item|an} hits the altar.',
  'altar.flash_pl': 'There is {color|an} flash as {item|an} hit the altar.',
  'altar.lands': '{item|An} lands on the altar.',
  'altar.lands_pl': '{item|An} land on the altar.',
  'altar.desecrate': 'How darest thou desecrate my altar!',
  'altar.whisper': 'A voice (could it be {god}?) whispers:',
  'altar.despite_deafness': 'Despite your deafness, you seem to hear {god} say:',
  'altar.infidel': '"Thou shalt pay, infidel!"',
  'kick.altar': 'You kick the altar.',
  'kick.something': 'You kick something.',
  'killer.kick.altar': 'kicking an altar',
};
