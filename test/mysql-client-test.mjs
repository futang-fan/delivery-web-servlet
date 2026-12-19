import assert from 'node:assert/strict';
import { writeFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { queryMysql, parseSqlNumber } from './mysql-client.mjs';

// 子进程输出直接进入文件，execFileSync 不再通过管道返回 stdout。
const queryArg = process.argv.find(arg => arg.startsWith('--execute='));
if (queryArg) {
    const query = queryArg.slice('--execute='.length);
    writeFileSync(1, query === 'empty' ? '' : '102\r\n');
    if (query === 'fail') {
        writeFileSync(2, 'simulated mysql failure');
        process.exitCode = 1;
    }
} else {
    const args = [fileURLToPath(import.meta.url)];
    const files = () => readdirSync(tmpdir()).filter(name => name.startsWith(`delivery-reliability-${process.pid}-`)).sort();
    const before = files();
    assert.equal(queryMysql(process.execPath, args, 'number'), '102');
    assert.equal(queryMysql(process.execPath, args, 'empty'), '');
    assert.throws(() => queryMysql(process.execPath, args, 'fail'),
        error => error.status === 1 && error.message.includes('simulated mysql failure'));
    assert.deepEqual(files(), before, '成功和失败后均删除结果文件');
    assert.equal(parseSqlNumber('102', 'stock'), 102);
    assert.equal(parseSqlNumber('0', 'count'), 0);
    for (const invalid of ['', ' ', '102\n103', 'NaN', '-1', '9007199254740992']) {
        assert.throws(() => parseSqlNumber(invalid, 'stock'));
    }
    console.log('MYSQL_CLIENT_OK');
}
