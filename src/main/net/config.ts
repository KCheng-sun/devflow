import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { safeStorage } from 'electron';

/** 客户端本地状态（非业务数据）：服务器地址、上次项目、迁移标记、llm 配置 */
export interface LocalConfig {
  serverUrl: string;
  lastProjectId?: number;
  migrated?: boolean;
  /** 迁移中途失败留下的半成品项目 id：重试前先删 */
  pendingMigrationProject?: number;
  llm?: Record<string, string>;
}

const DEFAULT_SERVER_URL = 'http://101.201.115.151:8080';

let dir = ''; // initPersistence 前为空（测试注入临时目录）
let safe: Pick<
  typeof safeStorage,
  'encryptString' | 'decryptString' | 'isEncryptionAvailable'
> = {
  // 无 electron 环境（测试）时的明文兜底
  encryptString: (s: string) => Buffer.from(s, 'utf8'),
  decryptString: (b: Buffer) => b.toString('utf8'),
  isEncryptionAvailable: () => false,
};

const configPath = () => join(dir, 'config.json');
const tokenPath = () => join(dir, 'token.bin');

/** app ready 后装配（safeStorage 才可用） */
export function initPersistence(
  userDataDir: string,
  // vitest 下 electron 导出为 undefined：默认参数兼作兑底，交给下方空值检查
  storage: typeof safeStorage | undefined = safeStorage,
): void {
  dir = userDataDir;
  if (storage && storage.isEncryptionAvailable()) safe = storage;
}

export function readConfig(): LocalConfig {
  try {
    if (existsSync(configPath()))
      return { ...JSON.parse(readFileSync(configPath(), 'utf8')) };
  } catch {
    // 损坏的配置当空配置
  }
  return { serverUrl: DEFAULT_SERVER_URL };
}

export function writeConfig(patch: Partial<LocalConfig>): void {
  const next = { ...readConfig(), ...patch };
  writeFileSync(configPath(), JSON.stringify(next, null, 2));
}

/** token 落盘（可用则 safeStorage 加密；32 字节 hex） */
export function saveToken(token: string): void {
  writeFileSync(tokenPath(), safe.encryptString(token));
}

export function loadToken(): string | null {
  try {
    if (!existsSync(tokenPath())) return null;
    const raw = safe.decryptString(readFileSync(tokenPath()));
    return raw || null;
  } catch {
    return null; // 解密失败（换机器/系统凭据变化）= 重新登录
  }
}

export function clearToken(): void {
  try {
    if (existsSync(tokenPath())) writeFileSync(tokenPath(), '');
  } catch {
    // 忽略：清不掉也不影响安全（下次覆盖）
  }
}
