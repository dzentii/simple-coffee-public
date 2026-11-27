import { Server } from 'socket.io';
import { getIo as getSocketIo } from './socketEmitter';

/**
 * Возвращает экземпляр Socket.IO Server.
 * @returns Server
 */
export const getIo = (): Server => {
    const io = getSocketIo();
    if (!io) {
        throw new Error('Socket.IO instance is not initialized or exported correctly.');
    }
    return io;
};
