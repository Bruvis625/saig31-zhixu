// Downsample the microphone independently of page rendering and main-thread timers.
class CallAudio extends AudioWorkletProcessor {
  constructor(){
    super()
    this.samples=new Int16Array(1536)
    this.pos=this.phase=this.sum=this.count=0
  }
  process(inputs){
    const input=inputs[0]?.[0]
    if(input)for(const v of input){
      this.sum+=v
      this.count++
      this.phase+=16000
      if(this.phase>=sampleRate){
        this.phase-=sampleRate
        this.samples[this.pos++]=Math.min(32767,Math.max(-32768,32768*this.sum/this.count))
        this.sum=this.count=0
        if(this.pos===1536){
          this.port.postMessage(this.samples,[this.samples.buffer])
          this.samples=new Int16Array(1536)
          this.pos=0
        }
      }
    }
    return true
  }
}
registerProcessor('call-audio',CallAudio)
