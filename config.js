/* 云端配置：打包时写进这里，用户侧完全不需要填地址和 key。
 * local: true —— 暂时不用云端：数据只存本机（localStorage），不登录、不上传。
 * 以后要恢复云同步：把 local 改成 false，填回 cloudUrl / cloudKey（步骤见 CLOUD.md）。
 */
window.APP_CONFIG = {
  local: true,
  cloudUrl: '',
  cloudKey: ''
};