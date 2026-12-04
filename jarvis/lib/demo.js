/* Sample devices so the app is usable before a Home Assistant hub exists.
 * Everything here is clearly labelled "(demo)" in replies; nothing touches a real device.
 */
function ent(entity_id, friendly_name, st, attrs = {}) {
  return { entity_id, state: st, attributes: { friendly_name, ...attrs } };
}

const DEMO = [
  ent('light.living_room', 'Living room light', 'on', { brightness: 180, supported_color_modes: ['brightness'] }),
  ent('light.bedroom', 'Bedroom light', 'off', { brightness: 0, supported_color_modes: ['brightness'] }),
  ent('light.kitchen', 'Kitchen light', 'off', { brightness: 0, supported_color_modes: ['brightness'] }),
  ent('switch.desk_fan', 'Desk fan', 'off'),
  ent('switch.coffee_maker', 'Coffee maker', 'off'),
  ent('cover.garage_door', 'Garage door', 'closed'),
  ent('lock.front_door', 'Front door', 'locked'),
  ent('climate.aircon', 'Aircon', 'cool', { current_temperature: 29, temperature: 24, min_temp: 16, max_temp: 30 }),
  ent('media_player.tv', 'Living room TV', 'playing', { volume_level: 0.4, media_title: 'Iron Man' }),
  ent('scene.movie_night', 'Movie night', 'scening'),
  ent('script.good_morning', 'Good morning routine', 'off'),
  ent('sensor.outdoor_temp', 'Outdoor temperature', '31', { unit_of_measurement: '°C' }),
  ent('binary_sensor.motion_hall', 'Hallway motion', 'off', { device_class: 'motion' }),
];

export function demoStates() { return structuredClone(DEMO); }

export function demoAgents() {
  return [
    { id: 'conversation.home_assistant', name: 'Assist (demo)' },
    { id: 'conversation.claude', name: 'Claude (demo)' },
  ];
}

export function demoService(domain, service, data) {
  const ids = [].concat(data?.entity_id || []);
  for (const id of ids) {
    const e = DEMO.find((x) => x.entity_id === id);
    if (!e) continue;
    const on = (v) => { e.state = v ? 'on' : 'off'; };
    if (service === 'toggle') {
      on(e.state !== 'on');
      if (e.state === 'on' && !e.attributes.brightness && 'brightness' in e.attributes) e.attributes.brightness = 255;
    } else if (service === 'turn_on') {
      on(true);
      if (data.brightness_pct != null) e.attributes.brightness = Math.round(data.brightness_pct * 2.55);
    } else if (service === 'turn_off') on(false);
    else if (service === 'open_cover') e.state = 'open';
    else if (service === 'close_cover') e.state = 'closed';
    else if (service === 'lock') e.state = 'locked';
    else if (service === 'unlock') e.state = 'unlocked';
    else if (service === 'set_temperature') e.attributes.temperature = data.temperature;
    else if (service === 'media_play_pause') e.state = e.state === 'playing' ? 'paused' : 'playing';
    else if (service === 'volume_set') e.attributes.volume_level = data.volume_level;
  }
  return null;
}

export function demoConverse(text) {
  const t = text.toLowerCase();
  const target = DEMO.find((e) => t.includes(e.attributes.friendly_name.toLowerCase()))
    || DEMO.find((e) => e.attributes.friendly_name.toLowerCase().split(' ').some((w) => w.length > 3 && t.includes(w)));
  const m = t.match(/\b(turn on|turn off|switch on|switch off|open|close|lock|unlock|play|pause)\b/);
  if (m && target) {
    const map = {
      'turn on': 'turn_on', 'switch on': 'turn_on', 'turn off': 'turn_off', 'switch off': 'turn_off',
      open: 'open_cover', close: 'close_cover', lock: 'lock', unlock: 'unlock',
      play: 'media_play_pause', pause: 'media_play_pause',
    };
    demoService(target.entity_id.split('.')[0], map[m[1]], { entity_id: target.entity_id });
    return `Done. ${target.attributes.friendly_name} is now ${target.state}. (demo)`;
  }
  if (/status|what.*(on|running)|report/.test(t)) {
    const on = DEMO.filter((e) => ['on', 'open', 'unlocked', 'playing'].includes(e.state)).map((e) => e.attributes.friendly_name);
    return on.length ? `Currently active: ${on.join(', ')}. (demo)` : 'Everything is off. (demo)';
  }
  return 'Demo mode: I can only handle simple commands like "turn on the bedroom light". Connect Home Assistant in Settings for real conversations.';
}
