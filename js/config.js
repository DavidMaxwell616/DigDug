// Match splash.png's native dimensions (7:9 aspect ratio).
export const WIDTH = 448;
export const HEIGHT = 576;
// splash-proportions.png: actors/tunnels occupy approximately 1/16 of the world width.
export const ACTOR_SIZE = WIDTH / 16;
export const WORLD_CELL_SIZE = WIDTH / 14;
export const PLAYER_SPEED = 160;
export const ENEMY_COUNT = 5;
export const ENEMY_SPEED = 50;
export const COLOR_PALETTE = {
    LEVEL_1: {
        'SKY': 0x000095,
        'TOP_LEVEL': 0xF9BE00,
        '2ND_LEVEL': 0xDC6C00,
        '3RD_LEVEL': 0xB72300,
        '4TH_LEVEL': 0x950000,
    },
    LEVEL_2: {
        'SKY': 0x01009A,
        'TOP_LEVEL': 0x91958E,
        '2ND_LEVEL': 0xB59643,
        '3RD_LEVEL': 0xFBB702,
        '4TH_LEVEL': 0xE06801,
    },
    LEVEL_3: {
        'SKY': 0x000095,
        'TOP_LEVEL': 0x949791,
        '2ND_LEVEL': 0x696A4B,
        '3RD_LEVEL': 0x476547,
        '4TH_LEVEL': 0x4C4F4B,
    },
};
