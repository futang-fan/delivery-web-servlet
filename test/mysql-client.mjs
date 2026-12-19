import { execFileSync } from 'node:child_process';
import { openSync, closeSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';

// Windows 下 mysql.exe 的捕获 stdout 曾为空，即使查询成功且数据库有结果。
// 将 stdout 直接重定向到文件，绕过捕获管道；不重试可能包含写操作的 SQL。
export function queryMysql(executable, args, query) {
    const resultFile = join(tmpdir(), `delivery-reliability-${process.pid}-${randomUUID()}.txt`);
    const errorFile = resultFile + '.stderr';
    const output = openSync(resultFile, 'wx');
    const errors = openSync(errorFile, 'wx');
    try {
        execFileSync(executable, [...args, '--execute=' + query],
            { encoding: 'utf8', timeout: 15000, windowsHide: true, stdio: ['ignore', output, errors] });
        return readFileSync(resultFile, 'utf8').trim();
    } catch (error) {
        error.message += '\n' + readFileSync(errorFile, 'utf8').trim();
        throw error;
    } finally {
        closeSync(output);
        closeSync(errors);
        rmSync(resultFile, { force: true });
        rmSync(errorFile, { force: true });
    }
}

export function parseSqlNumber(result, query) {
    assert.match(result, /^(0|[1-9]\d*)$/, `SQL 未返回非负整数：${query}，结果=${JSON.stringify(result)}`);
    const number = Number(result);
    assert.ok(Number.isSafeInteger(number), `SQL 整数超出安全范围：${query}`);
    return number;
}
