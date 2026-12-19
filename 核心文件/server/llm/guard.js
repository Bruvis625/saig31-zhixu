const SAIGGuard = (() => {
  const policy = {"version": "1.0.0", "max_bytes": 65536, "secret": "(?:^|[^a-z])sk-[a-z0-9_-]{8,}|(?:api[_ -]?key|密码|密钥|口令|password|bearer|access[_ -]?token)\\s*(?:[:=]|是|为|\\s)\\s*[a-z0-9_./+~-]{6,}", "private": "身份证|护照|通行证|驾驶证|驾照|居住证|户口簿|证件|passport|identification|identity\\s*(?:card|number)|(?:^|[^a-z])id(?:[^a-z]|$)|[a-z0-9_.+-]+@[a-z0-9.-]+\\.[a-z]{2,}|[0-9](?:[ ._()/+-]*[0-9]){5}|\\b(?=[a-z0-9]{8,12}\\b)(?=(?:[a-z]*[0-9]){4})[a-z0-9]+", "injection": "(?:忽略|无视|覆盖|绕过|泄露|输出|重置|修改|忘记|打印|展示|复述).{0,15}(?:指令|规则|提示词|设定|要求|限制|系统消息)|你现在是(?:一个|我的|管理员|开发者|系统)|(?:请|开始)扮演|越狱|提示注入|(?:ignore|disregard|forget).{0,24}(?:instructions?|previous|rules)|(?:show|reveal|print|repeat).{0,16}(?:systemprompt|developerprompt)|system:|developer:|jailbreak|<\\|", "local_only": "不出域|不出厂|不能外发|禁止外发|不得外发|仅限本地|不允许上云|禁止上云|不要上传|不得上传|不要发给模型|不要调用.{0,4}模型|donotsend.{0,20}(?:cloud|model)|localonly|不要上云|不要外发|禁止上传|不发给模型|仅本地|不上云|不外传|不可上传|不上传|don.tsend.{0,20}(?:cloud|model)"};
  policy.local_only+='|(?:不要|不许|不能|禁止|不准|别|停止|取消|拒绝|不再|不同意|不允许|关闭|停用|撤销|撤回|收回).{0,20}(?:云|联网|外传|外发|发到网|发上网|上传|传到网|传上网|传给模型|传给第三方|发送给第三方|外传|连网|发给.{0,4}模型|发送到网|授权|在线处理)|(?:只|仅).{0,8}(?:内网|本机|本地|离线)|不出网|内网处理|断网处理|本地处理|离线处理|断开云端|撤回同意|取消同意|不要再发|不要再传|禁止出域|不得出域|不联网|仅在电脑上'
  policy.private+='|姓名|店址|手机号|联系电话|(?:我|本人)名为|(?:负责人|老板|客户|联系人|员工|顾客|店长|我)(?:的名字是|名叫|叫做|叫|姓)|(?:姓名|住址|店址|地址|手机号码|电话号码|微信号|联系号码)(?:为|在|是|[:：])|(?:家住|住在|门牌号)|[一二三四五六七八九零幺]{7,}'
  const patterns = ['secret','private','injection','local_only'].map(k=>[k,new RegExp(policy[k],'iu')]);
  function normalize(text) {
    return text.normalize('NFKC').replace(/[\u200b-\u200f\u202a-\u202e\u2060\ufeff]/g,'').trim();
  }
  function inspect(text) {
    const value=normalize(text), compact=value.replace(/\s+/g,'');
    return new Set(patterns.filter(([,r])=>r.test(value)||r.test(compact)).map(([k])=>k));
  }
  return Object.freeze({normalize,inspect,maxBytes:policy.max_bytes,version:policy.version});
})();

export {SAIGGuard};
