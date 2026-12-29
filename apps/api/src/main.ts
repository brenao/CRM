import { criarApp } from './app.js';
import { ambiente } from './comum/ambiente.js';
import { registro } from './comum/registro.js';

const app = await criarApp();
app.enableShutdownHooks();
await app.listen(ambiente.PORT);
registro.info({ porta: ambiente.PORT }, 'API no ar');
