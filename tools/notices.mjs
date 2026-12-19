import {readFileSync,writeFileSync} from 'node:fs'

const notices=['LICENSE','THREE-LICENSE.txt','QR-LICENSE.txt']
writeFileSync('dist/licenses.txt',notices.map(path=>readFileSync(path,'utf8')).join('\n\n'))
