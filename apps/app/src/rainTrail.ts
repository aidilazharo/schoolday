type Stop = 'pond' | 'sky' | 'cloud' | 'hill' | 'soil' | 'stream' | 'home';
type Choice = {label:string, next:Stop} | {label:string, hint:string};

const trail:Record<Stop,{title:string, story:string, choices:Choice[]}> = {
  pond: {
    title:'School pond',
    story:'You are a drop of water. The sun warms the pond. How can you reach the sky?',
    choices:[
      {label:'Freeze', hint:'Freezing makes solid ice. Look for a change into gas.'},
      {label:'Evaporate', next:'sky'},
    ],
  },
  sky: {
    title:'Above the playground',
    story:'You escaped as invisible water vapour. The air cools. How can you join a cloud of tiny liquid drops?',
    choices:[
      {label:'Condense', next:'cloud'},
      {label:'Melt', hint:'Melting starts with a solid. You are a gas.'},
    ],
  },
  cloud: {
    title:'Cloud crossing',
    story:'You condensed into a droplet and merged with others. You are too heavy to stay aloft. How do you reach the hill below?',
    choices:[
      {label:'Rise as vapour', hint:'You are liquid now. Gravity pulls you down.'},
      {label:'Fall as rain', next:'hill'},
    ],
  },
  hill: {
    title:'Rain on the hillside',
    story:'Find a way back to the pond. Follow the surface or explore underground.',
    choices:[{label:'Join the stream', next:'stream'}, {label:'Soak into soil', next:'soil'}],
  },
  stream: {
    title:'Stream bend',
    story:'The pond lies below you. Which way does gravity carry the current?',
    choices:[
      {label:'Flow downhill', next:'home'},
      {label:'Climb uphill', hint:'Gravity pulls water towards lower ground.'},
    ],
  },
  soil: {
    title:'Beneath the garden',
    story:'You seep towards a spring that feeds the pond. Which layer lets you pass easily?',
    choices:[
      {label:'Solid uncracked rock', hint:'Look for connected gaps where water can flow.'},
      {label:'Loose gravel', next:'home'},
    ],
  },
  home: {
    title:'Back at the pond',
    story:'You travelled through evaporation, condensation and rain. Restart to explore the other route home.',
    choices:[],
  },
};

export function rainStop(value:string|null) {
  return value && value.length <= 6 && Object.hasOwn(trail,value) ? trail[value as Stop] : null;
}
