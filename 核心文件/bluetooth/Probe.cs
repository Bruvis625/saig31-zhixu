using System;
using System.Text;
using System.IO;
using System.Threading;
using System.Runtime.InteropServices;
using Microsoft.Win32;
using System.Collections.Generic;
using System.Text.RegularExpressions;
using System.Diagnostics;
using System.ServiceProcess;

[ComImport,Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class Enumerator {}
[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
[ComImport] interface Devices {
 void EnumAudioEndpoints(int flow,uint mask,out ListDevices list);
 void GetDefaultAudioEndpoint(int flow,int role,out Device output);
 void GetDevice([MarshalAs(UnmanagedType.LPWStr)]string id,out Device device);
}
[ComImport,Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface ListDevices {void GetCount(out uint n);void Item(uint i,out Device device);}
[ComImport,Guid("D666063F-1587-4E43-81F1-B948E807363F"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface Device {
 void Activate(ref Guid id,uint flags,IntPtr param,[MarshalAs(UnmanagedType.IUnknown)] out object obj);
 void OpenPropertyStore(uint mode,out IntPtr store);
 void GetId([MarshalAs(UnmanagedType.LPWStr)] out string id);
 void GetState(out uint state);
}
[ComImport,Guid("1CB9AD4C-DBFA-4c32-B178-C2F568A703B2"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface Client {
 void Initialize(int share,uint flags,long buffer,long period,IntPtr fmt,IntPtr session);
 void GetBufferSize(out uint frames);
 void GetStreamLatency(out long latency);
 void GetCurrentPadding(out uint pad);
 void IsFormatSupported(int share,IntPtr fmt,out IntPtr closest);
 void GetMixFormat(out IntPtr fmt);
 void GetDevicePeriod(out long normal,out long min);
 void Start();void Stop();void Reset();void SetEventHandle(IntPtr handle);
 void GetService(ref Guid id,[MarshalAs(UnmanagedType.IUnknown)] out object obj);
}
[ComImport,Guid("C8ADBD64-E71E-48a0-A4DE-185C395CD317"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface Capture {
 void GetBuffer(out IntPtr ptr,out uint count,out uint flags,IntPtr pos,IntPtr time);
 void ReleaseBuffer(uint count);
 void GetNextPacketSize(out uint count);
}
[ComImport,Guid("F294ACFC-3146-4483-A7BF-ADDCA7C260E2"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface Render {
 void GetBuffer(uint frames,out IntPtr ptr);
 void ReleaseBuffer(uint frames,uint flags);
}
class Probe {
 static string logfile;
 static void Log(string s){
   Console.WriteLine(s);
   if(logfile!=null)File.AppendAllText(logfile,DateTime.Now.ToString("HH:mm:ss.fff")+" "+s+Environment.NewLine,Encoding.UTF8);
 }
 static string Model(string name){
   if(!Regex.IsMatch(name,@"Hands.Free HF Audio|HF Audio",RegexOptions.IgnoreCase))return null;
   if(Regex.IsMatch(name,@"vivo\s*X100s\b",RegexOptions.IgnoreCase))return "vivo X100s";
   return null;
 }
 class Pair{
   public Device input,output;
   public string model="";
   public bool ready {get{return input!=null&&output!=null;}}
   public void Release(){
     if(input!=null)Marshal.ReleaseComObject(input);
     if(output!=null)Marshal.ReleaseComObject(output);
     input=output=null;
   }
 }
 static Pair Scan(out string summary){
   var enumerator=(Devices)new Enumerator();
   var pairs=new Dictionary<string,Pair>();
   var states=new List<string>();
   try{
    for(int flow=0;flow<2;flow++){
      string dir=flow==0?"Render":"Capture";
      using(var root=Registry.LocalMachine.OpenSubKey(@"SOFTWARE\Microsoft\Windows\CurrentVersion\MMDevices\Audio\"+dir))
      foreach(string key in root.GetSubKeyNames()){
        string name="";
        using(var props=root.OpenSubKey(key+@"\Properties")){
          if(props!=null)name=Convert.ToString(props.GetValue("{b3f8fa53-0004-438e-9003-51a46e139bfc},6"));
        }
        string model=Model(name);
        if(model==null)continue;
        string id="{0.0."+flow+".00000000}."+key;
        Device d;uint flags;
        try{enumerator.GetDevice(id,out d);d.GetState(out flags);}
        catch(COMException e){
          using(var saved=root.OpenSubKey(key))states.Add(model+" "+dir+" 系统记录状态 "+saved.GetValue("DeviceState")+"，直接查询 0x"+e.HResult.ToString("X8"));
          continue;
        }
        states.Add(model+" "+(flow==0?"发送":"接收")+" "+(flags==1?"活动":flags==8?"未连接":flags==4?"不在场":"禁用"));
        if(flags!=1){Marshal.ReleaseComObject(d);continue;}
        if(!pairs.ContainsKey(name))pairs[name]=new Pair{model=model};
        var pair=pairs[name];
        if((flow==0&&pair.output!=null)||(flow==1&&pair.input!=null)){
          Marshal.ReleaseComObject(d);
          foreach(var existing in pairs.Values)existing.Release();
          throw new Exception("发现重复的活动手机端点，无法安全选择。");
        }
        if(flow==0)pair.output=d;else pair.input=d;
      }

    }
   }finally{Marshal.ReleaseComObject(enumerator);}
   summary=states.Count==0?"没有发现受支持的手机 HF Audio 设备。":String.Join("  |  ",states);
   Pair chosen=null;
   foreach(var p in pairs.Values){
     if(!p.ready){p.Release();continue;}
     if(chosen!=null){
       foreach(var existing in pairs.Values)existing.Release();
       throw new Exception("多部手机同时活动，请仅连接测试手机。");
     }
     chosen=p;
   }
   return chosen;
 }
 static string Services(){
   var list=new List<string>();
   foreach(string name in new[]{"bthserv","BTAGService","PhoneSvc","Audiosrv","BthHFAud","BthHFEnum"}){
     string state;
     try{using(var s=new ServiceController(name))state=s.Status.ToString();}
     catch{state="无法查询";}
     list.Add(name+"="+state);
   }
   return String.Join(" ",list);
 }
 static bool Quit(){
   return !Console.IsInputRedirected&&Console.KeyAvailable&&Console.ReadKey(true).Key==ConsoleKey.Q;
 }
 static int TraceLink(int seconds){
   logfile=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"..","蓝牙断连排查.txt");
   Log("---- vivo X100s 只读排查 "+DateTime.Now.ToString("yyyy-MM-dd")+" ----");
   Log("不接听、不录音、不请求权限。请从手机蓝牙列表连接这台电脑一次。按 Q 结束。");
   using(var link=new Link()){
     try{link.Open(false,true,Log);}catch(Exception e){Log("通话接口查询失败 0x"+e.GetBaseException().HResult.ToString("X8"));}
     var watch=Stopwatch.StartNew();
     string prev="",prevRadio="",services="";
     long since=-1,nextCheck=0;
     int drops=0;
     bool both=false,connected=false;
     do{
       long now=watch.ElapsedMilliseconds;
       if(now>=nextCheck){
         string current=Services();
         if(current!=services)Log(current);
         services=current;nextCheck=now+2000;
       }
       string state=Link.BluetoothStatus(),summary;
       now=watch.ElapsedMilliseconds;
       if(state!=prevRadio){
         if(state=="已断开"&&since>=0){
           drops++;
           Log("观测到蓝牙连接持续 "+((now-since)/1000.0).ToString("0.00")+" 秒后断开。");
         }
         since=state=="已连接"?now:-1;
         prevRadio=state;
       }
       connected|=state=="已连接";
       var pair=Scan(out summary);
       if(pair!=null){both=true;pair.Release();}
       string snap="经典蓝牙 "+state+" | 路由 "+link.Routing()+" | "+summary;
       if(snap!=prev){Log(snap);prev=snap;}
       if(Quit())break;
       Thread.Sleep(250);
     }while(watch.Elapsed.TotalSeconds<seconds);
     Log("断开次数 "+drops+"。"+(connected?"曾观测到经典蓝牙连接。":"未观测到经典蓝牙连接。")+
         (both?"曾观测到两个活动端点，仍需双向通话实测。":"未观测到同时活动的收发端点，空闲时不能据此断定故障。"));
   }
   return 0;
 }
 class Stream : IDisposable{
   public Client client;
   public int channels,rate,bytes;
   public Capture capture;public Render render;
   public uint capacity;
   public Stream(Device device,bool input){
     Guid id=typeof(Client).GUID;
     object instance;device.Activate(ref id,23,IntPtr.Zero,out instance);client=(Client)instance;
     IntPtr fmt;client.GetMixFormat(out fmt);
     try{
       int tag=(ushort)Marshal.ReadInt16(fmt),bits=Marshal.ReadInt16(fmt,14);
       channels=Marshal.ReadInt16(fmt,2);rate=Marshal.ReadInt32(fmt,4);bytes=bits/8;
       if(tag==65534)tag=Marshal.ReadInt32(fmt,24);
       if(!((tag==3&&bits==32)||(tag==1&&bits==16))||channels<1||channels>8||rate<8000||rate>192000)throw new Exception("不支持此通话音频格式。");
       client.Initialize(0,0,1000000,0,fmt,IntPtr.Zero);
     }finally{Marshal.FreeCoTaskMem(fmt);}
     client.GetBufferSize(out capacity);
     id=input?typeof(Capture).GUID:typeof(Render).GUID;
     client.GetService(ref id,out instance);
     if(input)capture=(Capture)instance;else render=(Render)instance;
     Log((input?"接收":"发送")+" 已打开  "+rate+" Hz / "+channels+" 声道");
   }
   public void Dispose(){
     try{client.Stop();}catch{}
     if(capture!=null)Marshal.ReleaseComObject(capture);
     if(render!=null)Marshal.ReleaseComObject(render);
     Marshal.ReleaseComObject(client);
   }
 }
 static float[] Tone(int rate,int channels,int code){
   var buffer=new float[rate*channels*2];
   for(int t=0;t<rate*2;t++){
     double s=(double)t/rate*1.75;
     if(s>=code)break;
     double frac=s-Math.Floor(s);
     double amp=frac<0.53?Math.Min(1,Math.Min(frac,0.53-frac)*30)*0.055:0;
     for(int c=0;c<channels;c++)buffer[t*channels+c]=(float)(amp*Math.Sin(2*Math.PI*620*t/rate));
   }
   return buffer;
 }
 static void Test(Pair p){
   using(var rx=new Stream(p.input,true))
   using(var tx=new Stream(p.output,false)){
     int code=new Random().Next(1,4);
     var data=Tone(tx.rate,tx.channels,code);
     int sent=0,received=0,detected=0;
     Log("前 4 秒请对方说话，之后将向电话发送低音量短提示音。");
     rx.client.Start();tx.client.Start();
     var timer=Stopwatch.StartNew();
     while(timer.ElapsedMilliseconds<7300){
       uint count;
       rx.capture.GetNextPacketSize(out count);
       while(count>0&&timer.ElapsedMilliseconds<7300){
         IntPtr ptr;uint flags;rx.capture.GetBuffer(out ptr,out count,out flags,IntPtr.Zero,IntPtr.Zero);
         try{
           if(timer.ElapsedMilliseconds<4000){
             received+=(int)count;
             if((flags&2)==0){
               var samples=new float[(int)count*rx.channels];
               if(rx.bytes==4)Marshal.Copy(ptr,samples,0,samples.Length);
               else{var small=new short[samples.Length];Marshal.Copy(ptr,small,0,small.Length);for(int j=0;j<small.Length;j++)samples[j]=small[j]/32768f;}
               for(int j=0;j<samples.Length;j+=rx.channels)if(Math.Abs(samples[j])>0.005)detected++;
             }
           }
         }finally{rx.capture.ReleaseBuffer(count);}
         rx.capture.GetNextPacketSize(out count);
       }
       uint pad;tx.client.GetCurrentPadding(out pad);
       uint space=tx.capacity-pad;
       if(space>0){
         bool play=timer.ElapsedMilliseconds>=4300&&sent<data.Length;
         if(play)space=Math.Min(space,(uint)((data.Length-sent)/tx.channels));
         IntPtr ptr;tx.render.GetBuffer(space,out ptr);
         if(play){
           int len=(int)space*tx.channels;
           if(tx.bytes==4)Marshal.Copy(data,sent,ptr,len);
           else{var small=new short[len];for(int j=0;j<len;j++)small[j]=(short)(data[sent+j]*32767);Marshal.Copy(small,0,ptr,len);}
           sent+=len;
         }
         tx.render.ReleaseBuffer(space,play?0u:2u);
       }
       Thread.Sleep(8);
     }
     Log("接收帧数 "+received+"，超过阈值的帧数 "+detected+"。"+(detected>rx.rate/50?"检测到声音，仍需确认来自对端。":"没有检测到足够的声音。"));
     if(sent!=data.Length){Log("提示音没有完整写入。");return;}
     Console.Write("请向对方核实听到了几声，输入数字，未听到或不确定请输入 0：");
     bool match=Console.ReadLine()==code.ToString();
     Log("发送 "+code+" 声，"+(match?"对方确认数量一致。":"未确认送达。"));
   }
 }
 [MTAThread] static int Main(string[] args){
   Console.OutputEncoding=new UTF8Encoding(false);
   if(args.Length>0&&args[0]=="--assets"){
     foreach(int size in new int[]{44,50,150}){
       using(var image=new System.Drawing.Bitmap(size,size))
       using(var g=System.Drawing.Graphics.FromImage(image)){
         g.Clear(System.Drawing.Color.FromArgb(21,36,63));
         g.ScaleTransform(size/100f,size/100f);
         for(int i=0;i<5;i++){
           int height=new int[]{24,48,74,48,24}[i];
           g.FillRectangle(i==2?System.Drawing.Brushes.Coral:System.Drawing.Brushes.White,14+16*i,50-height/2,9,height);
         }
         image.Save(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,size==44?"Small.png":size==50?"Store.png":"Tile.png"),System.Drawing.Imaging.ImageFormat.Png);
       }
     }
     return 0;
   }
   if(args.Length==0){
     Environment.CurrentDirectory=Path.GetFullPath(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,".."));
     AppDomain.CurrentDomain.ProcessExit+=(sender,ev)=>{Console.WriteLine("按回车关闭。");Console.ReadLine();};
   }
   try{
    if(args.Length>0&&args[0]=="--self-test"){
      if(Model("vivo TWS 4 Hands-Free")!=null||Model("vivo X100s Hands-Free HF Audio")==null||Model("Realtek")!=null||Model("HONOR WIN RT Hands-Free HF Audio")!=null)throw new Exception("识别失败");
      for(int i=1;i<=3;i++){
        var t=Tone(16000,1,i);int pulses=0,prev=-10000;
        for(int j=0;j<t.Length;j++)if(Math.Abs(t[j])>0.01){if(j-prev>1000)pulses++;prev=j;}
        if(pulses!=i)throw new Exception("音频错误");
      }
      Log("PASS 手机识别与三组提示音");return 0;
    }
    if(args.Length>0&&args[0]=="--state"){Console.WriteLine(Link.BluetoothStatus());return 0;}
    if(args.Length>0&&args[0]=="--trace"){
      int seconds=90;
      if(args.Length>1&&(!Int32.TryParse(args[1],out seconds)||seconds<1||seconds>300))return 2;
      return TraceLink(seconds);
    }
    using(var link=new Link()){
    bool watch=args.Length==0||args[0]=="--watch";
    bool connect=false;
    try{
      if(watch){
        Console.WriteLine("仅测试 vivo X100s，不用联网。输入 D 只读排查 90 秒，C 尝试蓝牙直连，回车仅检查已有通道。");
        string action=(Console.ReadLine()??"").Trim().ToUpperInvariant();
        if(action=="D")return TraceLink(90);
        connect=action=="C";
        logfile=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"..","蓝牙通话检测结果.txt");
        Log("---- "+DateTime.Now.ToString("yyyy-MM-dd")+" "+(connect?"尝试直连":"检查已有通道")+" ----");
      }
      link.Open(connect,watch&&!connect,Log);
    }catch(Exception e){
      Log("蓝牙接口 0x"+e.GetBaseException().HResult.ToString("X8"));
      if(connect){
        Log("未完成直连。若显示 DeniedBySystem，请先核对是否从已注册的知序测试版启动。无需拨号。");
        return 1;
      }
    }

    if(watch){
      Log("只检测手机专用通话通道，不读取电脑麦克风，不保存音频。");
      Log("等待已有通话通道，最多三分钟，按 Q 退出。双通道活动后仍需输入 TEST 才能测试声音。");
    }
    string last="",prevStatus="";
    long since=-1;
    var clock=Stopwatch.StartNew();
    do{
      string summary;var pair=Scan(out summary);
      var state=Link.BluetoothStatus();
      long ms=clock.ElapsedMilliseconds;
      if(state!=prevStatus){
        if(state=="已断开"&&since>=0)Log("vivo X100s 本次观测到连接约 "+((ms-since)/1000.0).ToString("0.00")+" 秒。");
        since=state=="已连接"?ms:-1;
        prevStatus=state;
      }
      summary="vivo X100s 蓝牙"+state+" | "+summary;
      if(summary!=last){Log(summary);last=summary;}
      if(!watch){if(pair!=null)pair.Release();break;}
      if(pair!=null){
        Log("发现 "+pair.model+" 双通道。请确保仅在双方同意的测试电话中操作。");
        Console.Write("输入 TEST 并回车才会检测 4 秒声音和发送短音，直接回车退出：");
        pair.Release();
        if(Console.ReadLine()!="TEST")return 0;
        var fresh=Scan(out summary);
        if(fresh==null||fresh.model!=pair.model){Log("连接已变化，请重试。");return 1;}
        try{Test(fresh);}finally{fresh.Release();}return 0;
      }
      if(Quit())return 0;
      Thread.Sleep(300);
    }while(clock.Elapsed.TotalSeconds<180);
    if(watch)Log("未发现同时活动的手机输入输出设备，未测试音频。");
    return 0;
    }
   }catch(Exception e){Log("检测中止 0x"+e.HResult.ToString("X8")+" "+e.Message);return 1;}
 }
}
