using System;
using System.Linq;
using System.Threading.Tasks;
using System.Reflection;
using System.Runtime.ExceptionServices;
using System.Text.RegularExpressions;
class Link:IDisposable {
 object mine, observed;
 static Type Win(string ns,string name){
    string lib=ns=="Devices.Bluetooth"?"Windows.Devices.Bluetooth":ns.StartsWith("Devices")?"Windows.Devices":"Windows.ApplicationModel";
    return Type.GetType("Windows."+ns+"."+name+", "+lib+", ContentType=WindowsRuntime",true);
 }
 static object Call(object o,string name,params object[] args){
    Type t=o as Type??o.GetType();
    var m=t.GetMethods().First(x=>x.Name==name && x.GetParameters().Length==args.Length &&
       (args.Length==0||x.GetParameters()[0].ParameterType.IsInstanceOfType(args[0])));
    try{return m.Invoke(o is Type?null:o,args);}
    catch(TargetInvocationException e){ExceptionDispatchInfo.Capture(e.InnerException).Throw();throw;}
 }
 static object Result(object operation,Type result){
    var method=typeof(System.WindowsRuntimeSystemExtensions).GetMethods().First(m=>m.Name=="AsTask"&&m.IsGenericMethod&&m.GetGenericArguments().Length==1&&m.GetParameters().Length==1);
    var task=(Task)method.MakeGenericMethod(result).Invoke(null,new object[]{operation});
    if(!task.Wait(12000))throw new TimeoutException("等待 Windows 蓝牙接口超时");
    return task.GetType().GetProperty("Result").GetValue(task,null);
 }
 public static string BluetoothStatus(){
    try{
      var bt=Win("Devices.Bluetooth","BluetoothDevice");
      var info=Win("Devices.Enumeration","DeviceInformation");
      var selector=Call(bt,"GetDeviceSelectorFromPairingState",true);
      string key="System.Devices.Aep.IsConnected";
      var items=Result(Call(info,"FindAllAsync",selector,new string[]{key}),Win("Devices.Enumeration","DeviceInformationCollection"));
      foreach(var item in (System.Collections.IEnumerable)items){
        if(!Regex.IsMatch((string)Call(item,"get_Name"),@"vivo\s*X100s\b",RegexOptions.IgnoreCase))continue;
        var props=(System.Collections.Generic.IReadOnlyDictionary<string,object>)Call(item,"get_Properties");
        object active;
        if(props.TryGetValue(key,out active)&&active is bool)return (bool)active?"已连接":"已断开";
        return "连接状态未知";
      }
      return "未找到已配对的 vivo X100s";
    }catch(Exception e){return "状态不可用 0x"+e.GetBaseException().HResult.ToString("X8");}
 }
 public void Dispose(){if(mine!=null)Call(mine,"UnregisterApp");}
 public string Routing(){
    if(observed==null)return "未检测到通话接口";
    try{return Call(observed,"get_AudioRoutingStatus").ToString();}
    catch(Exception e){return "不可读 0x"+e.GetBaseException().HResult.ToString("X8");}
 }
 public void Open(bool connect, bool passive=false, Action<string> report=null){
    if(report==null)report=Console.WriteLine;
    var lines=Win("ApplicationModel.Calls","PhoneLineTransportDevice");
    var info=Win("Devices.Enumeration","DeviceInformation");
    var items=Result(Call(info,"FindAllAsync",Call(lines,"GetDeviceSelector")),Win("Devices.Enumeration","DeviceInformationCollection"));
    foreach(var item in (System.Collections.IEnumerable)items){
      if(!Regex.IsMatch((string)Call(item,"get_Name"),@"vivo\s*X100s\b",RegexOptions.IgnoreCase))continue;
      var phone=Call(lines,"FromId",Call(item,"get_Id"));
      if(phone==null)continue;
      observed=phone;
      report("已识别 vivo X100s，路由能力 "+Routing());
      try{report("本检测程序的线路注册状态 "+Call(phone,"IsRegistered"));}
      catch(Exception e){report("本检测程序的线路注册状态不可读 0x"+e.GetBaseException().HResult.ToString("X8"));}
      if(passive)return;
      var access=Result(Call(phone,"RequestAccessAsync"),Win("Devices.Enumeration","DeviceAccessStatus")).ToString();
      report("当前应用通话权限 "+access);
      if(access!="Allowed"){
         report("此进程未获线路管理权限。未发起连接。普通配对无法验证通话链路。");
         if(connect)throw new UnauthorizedAccessException();
         return;
      }
      if(!connect)return;
      if(!(bool)Call(phone,"IsRegistered")){
         Call(phone,"RegisterApp");
         mine=phone;
      }
      bool ok=(bool)Result(Call(phone,"ConnectAsync"),typeof(bool));
      report("HFP 连接请求 "+ok);
      if(!ok)throw new InvalidOperationException("Windows 未建立 HFP 通话连接。");
      return;
    }
    report("未发现 vivo X100s 的通话接口。");
    if(connect)throw new InvalidOperationException();
 }
}
