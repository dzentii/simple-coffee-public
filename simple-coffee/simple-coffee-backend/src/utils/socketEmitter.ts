import { Server as SocketServer } from 'socket.io';
import { redisClient } from '../infrastructure/redis';
import { logger } from './logger';

let ioInstance: SocketServer | null = null;
const SOCKET_EVENTS_CHANNEL = process.env.SOCKET_EVENTS_CHANNEL || 'socket:events';

interface SocketRelayEvent {
  room: string;
  event: string;
  payload: unknown;
}

/**
 * Вспомогательная функция для приведения любого ID к строке.
 * Помогает избежать ошибок, если передается объект из populate.
 */
const stringifyId = (id: any): string => {
    if (!id) return '';
    if (typeof id === 'string') return id;
    return id._id ? id._id.toString() : id.toString();
};

export const setIoInstance = (io: SocketServer) => {
    ioInstance = io;
};

export const getIo = (): SocketServer | null => ioInstance;

const emitLocally = (event: SocketRelayEvent) => {
    const io = getIo();
    if (!io) {
        return;
    }

    io.to(event.room).emit(event.event, event.payload);
};

const publishRelayEvent = async (event: SocketRelayEvent): Promise<void> => {
    if (!redisClient.isOpen) {
        return;
    }

    try {
        await redisClient.publish(SOCKET_EVENTS_CHANNEL, JSON.stringify(event));
    } catch (error) {
        logger.warn('socket_event_publish_failed', {
            channel: SOCKET_EVENTS_CHANNEL,
            event: event.event,
            room: event.room,
            error
        });
    }
};

const relaySocketEvent = (event: SocketRelayEvent) => {
    emitLocally(event);
    void publishRelayEvent(event);
};

/**
 * Уведомление об изменениях смен.
 * Теперь принимает coffeeShopId, который может быть объектом.
 */
export const emitShiftUpdate = (coffeeShopId: any, userId: any, action: 'created' | 'updated' | 'deleted', shift: any) => {
    const shopRoom = `coffeeshop:${stringifyId(coffeeShopId)}`;
    const userRoom = `user:${stringifyId(userId)}`;

    // Отправляем в комнату кофейни (видят все сотрудники этой точки)
    relaySocketEvent({
        room: shopRoom,
        event: 'shifts:updated',
        payload: { action, shift }
    });

    // Дублируем лично пользователю (полезно для уведомлений в приложении)
    relaySocketEvent({
        room: userRoom,
        event: 'shifts:updated',
        payload: { action, shift }
    });

    logger.info('socket_shift_update_emitted', {
        action,
        shopRoom,
        userRoom
    });
};

export const emitShiftDeleted = (coffeeShopId: any, payload: { id: string; user?: any; message?: string }) => {
    const shopRoom = `coffeeshop:${stringifyId(coffeeShopId)}`;

    relaySocketEvent({
        room: shopRoom,
        event: 'shifts:deleted',
        payload
    });
};

/**
 * Уведомление об изменениях пожеланий (Wishes).
 */
export const emitWishUpdate = (coffeeShopId: any, action: 'created' | 'updated' | 'deleted', wish: any) => {
    const shopRoom = `coffeeshop:${stringifyId(coffeeShopId)}`;

    // Менеджеры и бариста кофейни следят за обновлениями заявок
    relaySocketEvent({
        room: shopRoom,
        event: 'wishes:updated',
        payload: { action, wish }
    });

    logger.info('socket_wish_update_emitted', {
        action,
        shopRoom
    });
};

export const emitWishDeleted = (coffeeShopId: any, payload: { id: string; message?: string }) => {
    const shopRoom = `coffeeshop:${stringifyId(coffeeShopId)}`;

    relaySocketEvent({
        room: shopRoom,
        event: 'wishes:deleted',
        payload
    });
};

/**
 * Специальное событие для публикации расписания
 */
export const emitSchedulePublished = (coffeeShopId: any, data: { date: string, modifiedCount: number }) => {
    const shopRoom = `coffeeshop:${stringifyId(coffeeShopId)}`;

    relaySocketEvent({
        room: shopRoom,
        event: 'shifts:published',
        payload: data
    });

    logger.info('socket_schedule_published_emitted', {
        shopRoom,
        modifiedCount: data.modifiedCount
    });
};
