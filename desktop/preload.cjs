const { contextBridge, ipcRenderer } = require('electron')
const api = {
  platform: process.platform,
  onFlowChanged(listener) {
    const handle = (_event, spaceId) => listener(spaceId)
    ipcRenderer.on('pmflow:flowChanged', handle)
    return () => ipcRenderer.removeListener('pmflow:flowChanged', handle)
  },
  onReplyText(listener) {
    const handle = (_event, id, text) => listener(id, text)
    ipcRenderer.on('pmflow:replyText', handle)
    return () => ipcRenderer.removeListener('pmflow:replyText', handle)
  },
}
for (const method of [
  'flowList',
  'flowCreate',
  'flowControl',
  'flowPreview',
  'flowExport',
  'flowReview',
  'flowPairFigma',
  'flowPluginFolder',
  'flowDetect',
  'flowOfficePDF',
  'flowUsage',
  'connectorStatus',
  'connectorSave',
  'connectorFigma',
  'connectorDocument',
  'connectorPublish',
  'connectorTable',
  'connectorTask',
  'axureImport',
  'axurePreview',
  'axureOpen',
  'axureSitemap',
  'storageInfo',
  'copyText',
  'load',
  'save',
  'search',
  'importFile',
  'exportFile',
  'exportPDF',
  'exportOriginal',
  'detect',
  'serviceModels',
  'modelCatalog',
  'saveServiceKey',
  'run',
  'runDetailed',
  'cancel',
]) {
  api[method] = (...args) => ipcRenderer.invoke('pmflow:' + method, ...args)
}
contextBridge.exposeInMainWorld('pmflow', api)
