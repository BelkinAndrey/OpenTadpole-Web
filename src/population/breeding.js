import { cross, mutate, synthesize } from '../genetics/genome.js'
import { habitatDefaults } from '../sim/habitat.js'
import { readSettings } from '../sim/settings.js'

export const maxPopulation = 120
export const defaults = {
  count:6, strength:5, metric:'life', seconds:300, speed:0, seed:454,
  automatic:false, lifespan:3, births:2,
}
const environment = ['width','height','viscosity','diffusion','scentStrength','receptorContrast', ...Object.keys(habitatDefaults)]
export function conditions(options, scene) {
  const clean = readSettings(scene)
  const settings = Object.fromEntries(environment.map(k=>[k,clean[k]]))
  const {metric,seconds,seed} = options
  return {settings,metric,seconds,seed}
}
export const signature = test => JSON.stringify(test)
export const emptyPool = () => ({members:[],serial:0,cycle:0,options:{...defaults}})
export const hueColor = hue => 'hsl('+hue+' 69% 65%)'
const randomSeed = random => Math.floor(random()*4294967296)

// Keep the specimen's own markings, including for previously saved cohorts
// whose genome was created before the colour traits were assigned.
export function specimenGenome(member) {
  return structuredClone({...member.genome, look:member.look})
}

// Markings are heritable visual traits only. Preserve both parent colours
// instead of averaging the two hues into an unrelated third colour.
function appearance(parents,strength,number,random) {
  const [a,b]=parents
  const drift = () => (random()-.5)*Math.min(50,strength*2)
  if (!a) {
    const hue = (155+number*137.508)%360
    return {hue,accent:hue+30+random()*55,pattern:randomSeed(random)}
  }
  return {
    hue:a.look.hue+drift(), accent:(b ? b.look.hue : a.look.accent)+drift(),
    pattern:a.look.pattern,
  }
}
function make(number,genome,parents,strength,random) {
  const genes = strength ? genome.genes.map(g=>mutate(g,strength,randomSeed(random))) : structuredClone(genome.genes)
  const copy = {...genome,genes}
  synthesize(copy)
  return {
    number, genome:copy, strength, age:0, generation:parents.length ? 1+Math.max(...parents.map(p=>p.generation)) : 0,
    parents:parents.map(p=>({number:p.number,hue:p.look.hue})),
    look:appearance(parents,strength,number,random), pose:randomSeed(random),
  }
}

export function addMembers(pool, genome, count, strength, parents=[], cut=21, random=Math.random) {
  if (!Number.isInteger(count) || count<1 || pool.members.length+count>maxPopulation)
    throw Error('В популяции помещается до '+maxPopulation+' особей')
  if (!Number.isFinite(strength) || strength<0 || strength>30) throw Error('Проверьте силу мутаций')
  const [a,b] = parents
  if (b) {
    if (a.number===b.number) throw Error('Выберите двух разных родителей')
    genome=cross(a.genome,b.genome,cut)
    if (!genome.genes.some(g=>g.along<cut) || !genome.genes.some(g=>g.along>=cut))
      throw Error('Сдвиньте границу, чтобы передать гены обоих родителей')
    genome.name='Потомок №'+a.number+' × №'+b.number
  } else if (a) genome=a.genome
  const newborn = Array.from({length:count}, (_,i)=>make(pool.serial+i+1,genome,parents,strength,random))
  return {...pool,serial:pool.serial+count,members:[...pool.members,...newborn]}
}

export function crossoverSites(a,b) {
  // Try a cut immediately past each locus in the first parent. When both
  // parents only have one identical locus, only cloning is possible.
  const positions = [...new Set(a.genome.genes.map(g=>g.along))].sort((x,y)=>x-y)
  const sites = []
  const loci = new Map(a.genome.genes.map(g=>[g.id,g.along]))
  for (const pos of positions) {
    const next = b.genome.genes.find(g=>g.along>pos && (loci.get(g.id) ?? Infinity)>pos)
    if (next) sites.push((pos+Math.min(next.along,loci.get(next.id) ?? Infinity))/2)
  }
  return sites
}

export function nextCycle(pool, key, random=Math.random) {
  const {births,lifespan,strength} = pool.options
  if (!pool.members.length || pool.members.some(p=>p.result?.key!==key))
    throw Error('Для отбора завершите испытания в одинаковых условиях')
  if (!Number.isInteger(births) || !Number.isInteger(lifespan) || births<1 || lifespan<1 ||
    births*lifespan>maxPopulation) throw Error('Проверьте число потомков и среднюю жизнь')
  const ranked = pool.members.map(p=>({...p,age:p.age+1,tie:random()}))
    .sort((a,b)=>b.result.fitness-a.result.fitness || a.tie-b.tie)
  const best = ranked.slice(0,Math.max(2,Math.ceil(ranked.length/2)))
  const pick = list => list[Math.floor(random()*list.length)]
  // With B births every round and a target of B*L individuals the mean
  // residence time at equilibrium is L rounds. Fitness decides who stays.
  const survivors = ranked.slice(0,births*(lifespan-1)).sort((a,b)=>a.number-b.number)
  let next = {...pool,cycle:pool.cycle+1, members:survivors}
  for (let i=0;i<births;i++) {
    const a=pick(best), others=best.filter(n=>n!==a)
    const b=others.length && random()<.7 ? pick(others) : null
    const sites=b ? crossoverSites(a,b) : []
    if (sites.length) {
      try {
        next=addMembers(next,null,1,strength,[a,b],pick(sites),random)
        continue
      } catch {
        // A hybrid can exceed the neural engine's cell or synapse budget.
      }
    }
    next=addMembers(next,null,1,strength,[a],undefined,random)
  }
  return next
}
