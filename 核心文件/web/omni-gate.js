// Judge the energy of a short syllable, not individual 128-sample render blocks.
// Keep quieter syllables once a nearby voice has opened the gate.
class NearMic extends AudioWorkletProcessor {
  constructor(){
    super()
    this.buf=new Float32Array(Math.round(sampleRate*.135))
    this.window=new Float32Array(Math.round(sampleRate*.02))
    this.mode='near'
    this.reset()
    this.port.onmessage=({data})=>{
      this.mode=data.mode;this.pressed=data.pressed;this.reset()
    }
  }
  reset(){
    this.i=this.pos=this.above=this.hold=this.tail=this.energy=0
    this.window.fill(0);this.buf.fill(0)
  }
  process(inputs,outputs){
    const x=inputs[0][0],out=outputs[0][0]
    if(!x)return true
    if(this.mode==='manual'){
      if(this.pressed)out.set(x)
      return true
    }
    const threshold=this.mode==='strict'?.042:this.mode==='soft'?.005:.0195
    const floor=threshold*.45
    for(let j=0;j<x.length;j++){
      const v=x[j]*x[j]
      this.energy+=v-this.window[this.pos]
      this.window[this.pos]=v
      this.pos=(this.pos+1)%this.window.length
      const power=this.energy/this.window.length
      const onset=this.tail>0?threshold*.54:threshold
      if(power>=onset*onset&&v>=onset*onset*.2)this.above++
      else this.above=Math.max(0,this.above-.16)
      if(this.above>=sampleRate*.0075){
        this.above=sampleRate*.0075
        this.hold=sampleRate*.46
        if(power>=threshold*threshold)this.tail=sampleRate*1.15
      }else if(this.tail>0&&this.hold>0&&power>floor*floor){
        this.hold=Math.max(this.hold,sampleRate*.34)
      }
      if(this.tail>0)this.tail--
      if(this.hold>0)out[j]=this.buf[this.i]*Math.min(1,this.hold--/(sampleRate*.008))
      this.buf[this.i]=x[j]
      this.i=(this.i+1)%this.buf.length
    }
    return true
  }
}
registerProcessor('near-mic',NearMic)




