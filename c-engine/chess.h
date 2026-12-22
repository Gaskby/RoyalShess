#ifndef MYHEADER_H
#define MYHEADER_H

#include <stdbool.h>

enum GameState {
    Run,
    Stop
};

enum Color {
    Black,
    White
};

enum Tipo {
    Peon,
    Alfil,
    Torre,
    Reina,
    Rey,
    Caballo,
    Nada,
    trazo,
};

typedef struct pieza
{
    enum Color Color;
    enum Tipo TipoPieza;
    int turno;
} pieza;

typedef struct
{
    int size;
    pieza **board;
} tablero;

// funciones de hacer el set up
void set(tablero *tabla);
void SetTable(tablero *tabla);

// funciones que realizan la seleccion de piezas
bool comp(tablero *tabla, int Color, int x, int y);

// funciones de logica
bool PeonMove_check(tablero *tabla, int X_inicial, int y_inicial, int X_finales, int y_finales);
bool CaballoCheck(tablero *tabla, int X_inicial, int y_inicial, int X_finales, int y_finales);
bool TorreCheck(tablero *tabla, int X_inicial, int y_inicial, int X_finales, int y_finales);
bool AlfilCheck(tablero *tabla, int X_inicial, int y_inicial, int X_finales, int y_finales);
bool ReyCheck(tablero *tabla, int X_inicial, int y_inicial, int X_finales, int y_finales);
bool ReinaCheck(tablero *tabla, int X_inicial, int y_inicial, int X_finales, int y_finales);

// funciones para visualizar/marcar los movimientos posibles de las piezas
void clean(tablero *tabla);
void possiblemov(tablero *tabla, int X_inicial, int y_inicial, bool (*checkFunc)(tablero*, int, int, int, int), bool (*checkTrac)(tablero*, int, int, int, int), int jaque);
void possiblemovVoid(tablero *tabla, int X_inicial, int y_inicial, bool (*checkFunc)(tablero*, int, int, int, int), int jaque);
bool checkTrajAlfil(tablero *tabla, int X_inicial, int y_inicial, int X_finales, int y_finales);
bool checkTrajTorre(tablero *tabla, int X_inicial, int y_inicial, int X_finales, int y_finales);
bool checkTrajReina(tablero *tabla, int X_inicial, int y_inicial, int X_finales, int y_finales);

// funciones del jaque
int CheckJaqueRey(tablero *tabla, int X_inicial, int y_inicial, int Color);

// utilidades
int absolut(int x);
bool traped(tablero *tabla, int X_inicial, int y_inicial, bool (*checkFunc)(tablero*, int, int, int, int), bool (*checkTrac)(tablero*, int, int, int, int));

// reglas especiales de RoyalShess (mismo patron X_inicial/y_inicial y xTemp/yTemp)
bool CarrilTorreCheck(tablero *tabla, int X_finales, int y_finales, int exX, int exY, int minLargo);
int  PeajeTorre(tablero *tabla, int X_inicial, int y_inicial, int X_finales, int y_finales, int minLargo, int peaje);
bool EnroqueValido(tablero *tabla, int Color, int X_inicial, int y_inicial, int y_finales);
bool CasillaAtacada(tablero *tabla, int Color, int X_finales, int y_finales);
bool CasillaDefendida(tablero *tabla, int Color, int X_finales, int y_finales);
int  CosteMovimiento(tablero *tabla, int Color, int X_inicial, int y_inicial, int X_finales, int y_finales,
                     int costeBase, int recargoJaque, int rachaPeon, int descCaballo,
                     int rachaReina, int minReina, int minLargoTorre, int peajeTorre, int cuponGratis);

// puente exportado para WebAssembly / tests nativos
void wasm_init(void);
void wasm_clear_board(void);
void wasm_set_cell(int r, int c, int tipo, int color, int turno);
int  wasm_gen_moves(int X_inicial, int y_inicial);
int  wasm_get_move(int idx);
int  wasm_in_check(int color);
int  wasm_rook_toll(int X_inicial, int y_inicial, int X_finales, int y_finales, int minLargo, int peaje);
int  wasm_castle_ok(int Color, int X_inicial, int y_inicial, int y_finales);
int  wasm_sq_attacked(int Color, int X_finales, int y_finales);
int  wasm_sq_defended(int Color, int X_finales, int y_finales);
int  wasm_move_cost(int Color, int X_inicial, int y_inicial, int X_finales, int y_finales,
                    int costeBase, int recargoJaque, int rachaPeon, int descCaballo,
                    int rachaReina, int minReina, int minLargoTorre, int peajeTorre, int cuponGratis);

#endif
