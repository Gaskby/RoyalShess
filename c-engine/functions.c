/* Motor original en C rescatado y depurado (cero fugas de memoria, cero UB).
   Conserva los structs, enums, doble puntero (pieza **board) y punteros a
   funcion originales de ajedrez.c / chess.h / functions.c. */
#include <stdbool.h>
#include "chess.h"

#ifdef __wasm__
#define WASM_EXPORT(name) __attribute__((export_name(name)))
#else
#define WASM_EXPORT(name)
#endif

/* Memoria estatica para respaldar el doble puntero pieza **board sin fugas
   de malloc (adioooos malloc(sizeof(pieza)) "Nadita" en cada jugada). */
static pieza mem_rows[8][8];
static pieza *mem_ptrs[8];
static tablero global_tabla;

static bool inside_board(int x, int y)
{
    return x >= 0 && x < 8 && y >= 0 && y < 8;
}

void set(tablero *tabla)
{
    tabla->size = 8;
    for (int i = 0; i < 8; i++)
    {
        mem_ptrs[i] = mem_rows[i];
    }
    tabla->board = mem_ptrs;

    for (int i = 0; i < 8; i++)
    {
        for (int j = 0; j < 8; j++)
        {
            tabla->board[i][j].TipoPieza = Nada;
            tabla->board[i][j].Color = Black;
            tabla->board[i][j].turno = 0;
        }
    }
}

void SetTable(tablero *tabla)
{
    /* Piezas por valor en pila (sin los 12 malloc sin free originales).
       Orientacion alineada con RoyalShess: Negras en filas 0..1, Blancas en 6..7. */
    pieza PeonBlack    = { Black, Peon,    0 };
    pieza CaballoBlack = { Black, Caballo, 0 };
    pieza TorreBlack   = { Black, Torre,   0 };
    pieza AlfilBlack   = { Black, Alfil,   0 };
    pieza ReyBlack     = { Black, Rey,     0 };
    pieza ReinaBlack   = { Black, Reina,   0 };

    pieza PeonWhite    = { White, Peon,    0 };
    pieza CaballoWhite = { White, Caballo, 0 };
    pieza TorreWhite   = { White, Torre,   0 };
    pieza AlfilWhite   = { White, Alfil,   0 };
    pieza ReyWhite     = { White, Rey,     0 };
    pieza ReinaWhite   = { White, Reina,   0 };

    // peones
    for (int i = 0; i < 8; i++)
    {
        tabla->board[1][i] = PeonBlack;
        tabla->board[6][i] = PeonWhite;
    }

    // torres
    tabla->board[0][0] = TorreBlack;
    tabla->board[0][7] = TorreBlack;
    tabla->board[7][0] = TorreWhite;
    tabla->board[7][7] = TorreWhite;

    // caballo
    tabla->board[0][1] = CaballoBlack;
    tabla->board[0][6] = CaballoBlack;
    tabla->board[7][1] = CaballoWhite;
    tabla->board[7][6] = CaballoWhite;

    // alfil (corregido el bug donde las negras tenian *AlfilWhite)
    tabla->board[0][2] = AlfilBlack;
    tabla->board[0][5] = AlfilBlack;
    tabla->board[7][2] = AlfilWhite;
    tabla->board[7][5] = AlfilWhite;

    // reina
    tabla->board[0][3] = ReinaBlack;
    tabla->board[7][3] = ReinaWhite;

    // rey
    tabla->board[0][4] = ReyBlack;
    tabla->board[7][4] = ReyWhite;
}

// comprobaciones (corregido x <= 8 || y <= 8 que provocaba out-of-bounds)
bool comp(tablero *tabla, int Color, int x, int y)
{
    if (!inside_board(x, y))
        return false;
    if (tabla->board[x][y].TipoPieza == Nada || tabla->board[x][y].TipoPieza == trazo)
        return false;
    if ((int)tabla->board[x][y].Color != Color)
        return false;

    switch (tabla->board[x][y].TipoPieza)
    {
    case Peon:
        return traped(tabla, x, y, &PeonMove_check, 0);
    case Torre:
        return traped(tabla, x, y, &TorreCheck, &checkTrajTorre);
    case Alfil:
        return traped(tabla, x, y, &AlfilCheck, &checkTrajAlfil);
    case Caballo:
        return traped(tabla, x, y, &CaballoCheck, 0);
    case Reina:
        return traped(tabla, x, y, &ReinaCheck, &checkTrajReina);
    case Rey:
        return traped(tabla, x, y, &ReyCheck, 0);
    default:
        return false;
    }
}

////// comienza la logica de las piezas

bool PeonMove_check(tablero *tabla, int X_inicial, int y_inicial, int X_finales, int y_finales)
{
    if (!inside_board(X_inicial, y_inicial) || !inside_board(X_finales, y_finales))
        return false;

    int xTemp = X_finales - X_inicial;
    int yTemp = y_finales - y_inicial;

    enum Color col = tabla->board[X_inicial][y_inicial].Color;
    /* Blancas suben desde fila 6 (dir = -1), Negras bajan desde fila 1 (dir = +1) */
    int dir = (col == White) ? -1 : 1;
    int filaInicio = (col == White) ? 6 : 1;

    pieza dest = tabla->board[X_finales][y_finales];
    bool destVacio = (dest.TipoPieza == Nada || dest.TipoPieza == trazo);

    // Avance de 1 casilla hacia adelante (solo si esta vacia)
    if (xTemp == dir && yTemp == 0 && destVacio)
    {
        return true;
    }

    // Avance doble inicial (solo desde su fila inicial y sin pieza bloqueando en medio)
    if (X_inicial == filaInicio && xTemp == 2 * dir && yTemp == 0 && destVacio)
    {
        pieza medio = tabla->board[X_inicial + dir][y_inicial];
        if (medio.TipoPieza == Nada || medio.TipoPieza == trazo)
        {
            return true;
        }
    }

    // Captura diagonal real (corregido el bug yTemp + xTemp == +-2 del peon cangrejo)
    if (xTemp == dir && absolut(yTemp) == 1 && !destVacio && dest.Color != col)
    {
        return true;
    }

    return false;
}

bool CaballoCheck(tablero *tabla, int X_inicial, int y_inicial, int X_finales, int y_finales)
{
    (void)tabla;
    int xTemp = absolut(X_finales - X_inicial);
    int yTemp = absolut(y_finales - y_inicial);

    if ((xTemp == 2 && yTemp == 1) || (yTemp == 2 && xTemp == 1))
    {
        return true;
    }
    return false;
}

bool TorreCheck(tablero *tabla, int X_inicial, int y_inicial, int X_finales, int y_finales)
{
    (void)tabla;
    int xTemp = X_finales - X_inicial;
    int yTemp = y_finales - y_inicial;

    if (xTemp == 0 && yTemp == 0)
        return false;

    if ((yTemp >= -7 && yTemp <= 7) && xTemp == 0)
        return true;

    if ((xTemp >= -7 && xTemp <= 7) && yTemp == 0)
        return true;

    return false;
}

bool AlfilCheck(tablero *tabla, int X_inicial, int y_inicial, int X_finales, int y_finales)
{
    (void)tabla;
    int xTemp = absolut(X_finales - X_inicial);
    int yTemp = absolut(y_finales - y_inicial);

    if (xTemp == 0)
        return false;

    return xTemp == yTemp;
}

bool ReyCheck(tablero *tabla, int X_inicial, int y_inicial, int X_finales, int y_finales)
{
    int xTemp = absolut(X_finales - X_inicial);
    int yTemp = absolut(y_finales - y_inicial);

    if ((xTemp == 1 && yTemp == 0) || (xTemp == 0 && yTemp == 1) || (xTemp == 1 && yTemp == 1))
    {
        return true;
    }

    /* Enroque: rey sin mover (turno == 0) en columna 4, camino libre y torre sin mover */
    pieza rey = tabla->board[X_inicial][y_inicial];
    if (X_finales == X_inicial && y_inicial == 4 && rey.turno == 0)
    {
        // Enroque corto (columna 6, torre en 7)
        if (y_finales == 6)
        {
            pieza t = tabla->board[X_inicial][7];
            bool libre5 = (tabla->board[X_inicial][5].TipoPieza == Nada || tabla->board[X_inicial][5].TipoPieza == trazo);
            bool libre6 = (tabla->board[X_inicial][6].TipoPieza == Nada || tabla->board[X_inicial][6].TipoPieza == trazo);
            if (libre5 && libre6 && t.TipoPieza == Torre && t.Color == rey.Color && t.turno == 0)
                return true;
        }
        // Enroque largo (columna 2, torre en 0)
        if (y_finales == 2)
        {
            pieza t = tabla->board[X_inicial][0];
            bool libre1 = (tabla->board[X_inicial][1].TipoPieza == Nada || tabla->board[X_inicial][1].TipoPieza == trazo);
            bool libre2 = (tabla->board[X_inicial][2].TipoPieza == Nada || tabla->board[X_inicial][2].TipoPieza == trazo);
            bool libre3 = (tabla->board[X_inicial][3].TipoPieza == Nada || tabla->board[X_inicial][3].TipoPieza == trazo);
            if (libre1 && libre2 && libre3 && t.TipoPieza == Torre && t.Color == rey.Color && t.turno == 0)
                return true;
        }
    }

    return false;
}

bool ReinaCheck(tablero *tabla, int X_inicial, int y_inicial, int X_finales, int y_finales)
{
    return TorreCheck(tabla, X_inicial, y_inicial, X_finales, y_finales) ||
           AlfilCheck(tabla, X_inicial, y_inicial, X_finales, y_finales);
}

// funciones de visualizacion / marcado de movimientos posibles con trazo

void clean(tablero *tabla)
{
    for (int i = 0; i < 8; i++)
    {
        for (int j = 0; j < 8; j++)
        {
            if (tabla->board[i][j].TipoPieza == trazo)
            {
                tabla->board[i][j].TipoPieza = Nada;
            }
        }
    }
}

void possiblemov(tablero *tabla, int X_inicial, int y_inicial, bool (*checkFunc)(tablero*, int, int, int, int), bool (*checkTrac)(tablero*, int, int, int, int), int jaque)
{
    (void)jaque;
    for (int i = 0; i < 8; i++)
    {
        for (int j = 0; j < 8; j++)
        {
            if (tabla->board[i][j].TipoPieza == Nada &&
                checkFunc(tabla, X_inicial, y_inicial, i, j) &&
                checkTrac(tabla, X_inicial, y_inicial, i, j))
            {
                tabla->board[i][j].TipoPieza = trazo;
            }
        }
    }
}

void possiblemovVoid(tablero *tabla, int X_inicial, int y_inicial, bool (*checkFunc)(tablero*, int, int, int, int), int jaque)
{
    (void)jaque;
    for (int i = 0; i < 8; i++)
    {
        for (int j = 0; j < 8; j++)
        {
            if (tabla->board[i][j].TipoPieza == Nada &&
                checkFunc(tabla, X_inicial, y_inicial, i, j))
            {
                tabla->board[i][j].TipoPieza = trazo;
            }
        }
    }
}

bool checkTrajAlfil(tablero *tabla, int X_inicial, int y_inicial, int X_finales, int y_finales)
{
    int xTemp = X_finales - X_inicial;
    int yTemp = y_finales - y_inicial;
    int Mov = absolut(xTemp);

    if (Mov == 0 || Mov != absolut(yTemp))
    {
        return false;
    }

    int stepX = (xTemp > 0) ? 1 : -1;
    int stepY = (yTemp > 0) ? 1 : -1;

    for (int i = 1; i < Mov; i++)
    {
        enum Tipo t = tabla->board[X_inicial + i * stepX][y_inicial + i * stepY].TipoPieza;
        if (t != Nada && t != trazo)
        {
            return false;
        }
    }
    return true;
}

bool checkTrajTorre(tablero *tabla, int X_inicial, int y_inicial, int X_finales, int y_finales)
{
    int xTemp = X_finales - X_inicial;
    int yTemp = y_finales - y_inicial;

    if (!((xTemp == 0 && yTemp != 0) || (yTemp == 0 && xTemp != 0)))
    {
        return false;
    }

    int Mov = absolut(xTemp + yTemp);
    int stepX = (xTemp == 0) ? 0 : ((xTemp > 0) ? 1 : -1);
    int stepY = (yTemp == 0) ? 0 : ((yTemp > 0) ? 1 : -1);

    for (int i = 1; i < Mov; i++)
    {
        enum Tipo t = tabla->board[X_inicial + i * stepX][y_inicial + i * stepY].TipoPieza;
        if (t != Nada && t != trazo)
        {
            return false;
        }
    }
    return true;
}

bool checkTrajReina(tablero *tabla, int X_inicial, int y_inicial, int X_finales, int y_finales)
{
    return checkTrajAlfil(tabla, X_inicial, y_inicial, X_finales, y_finales) ||
           checkTrajTorre(tabla, X_inicial, y_inicial, X_finales, y_finales);
}

int absolut(int x)
{
    return (x < 0) ? (x * -1) : x;
}

bool traped(tablero *tabla, int X_inicial, int y_inicial, bool (*checkFunc)(tablero*, int, int, int, int), bool (*checkTrac)(tablero*, int, int, int, int))
{
    enum Color miColor = tabla->board[X_inicial][y_inicial].Color;
    for (int i = 0; i < 8; i++)
    {
        for (int j = 0; j < 8; j++)
        {
            enum Tipo dst = tabla->board[i][j].TipoPieza;
            bool libreORival = (dst == Nada || dst == trazo || tabla->board[i][j].Color != miColor);
            if (!libreORival)
                continue;
            if (checkFunc(tabla, X_inicial, y_inicial, i, j) &&
                (!checkTrac || checkTrac(tabla, X_inicial, y_inicial, i, j)))
            {
                return true;
            }
        }
    }
    return false;
}

/* Funcion declarada en chess.h original (linea 78): devuelve 1 si el rey en
   (X_inicial, y_inicial) del bando Color esta bajo ataque rival, 0 si no. */
int CheckJaqueRey(tablero *tabla, int X_inicial, int y_inicial, int Color)
{
    if (!inside_board(X_inicial, y_inicial))
        return 0;

    for (int i = 0; i < 8; i++)
    {
        for (int j = 0; j < 8; j++)
        {
            pieza p = tabla->board[i][j];
            if (p.TipoPieza == Nada || p.TipoPieza == trazo || (int)p.Color == Color)
                continue;

            bool ataca = false;
            switch (p.TipoPieza)
            {
            case Peon:
                ataca = PeonMove_check(tabla, i, j, X_inicial, y_inicial);
                break;
            case Caballo:
                ataca = CaballoCheck(tabla, i, j, X_inicial, y_inicial);
                break;
            case Alfil:
                ataca = AlfilCheck(tabla, i, j, X_inicial, y_inicial) &&
                        checkTrajAlfil(tabla, i, j, X_inicial, y_inicial);
                break;
            case Torre:
                ataca = TorreCheck(tabla, i, j, X_inicial, y_inicial) &&
                        checkTrajTorre(tabla, i, j, X_inicial, y_inicial);
                break;
            case Reina:
                ataca = ReinaCheck(tabla, i, j, X_inicial, y_inicial) &&
                        checkTrajReina(tabla, i, j, X_inicial, y_inicial);
                break;
            case Rey:
                ataca = (absolut(X_inicial - i) <= 1 && absolut(y_inicial - j) <= 1 && (i != X_inicial || j != y_inicial));
                break;
            default:
                break;
            }
            if (ataca)
                return 1;
        }
    }
    return 0;
}

////// comienzan las reglas especiales de RoyalShess (mismo patron del motor original)

bool CarrilTorreCheck(tablero *tabla, int X_finales, int y_finales, int exX, int exY, int minLargo)
{
    int dirs[4][2] = { {-1, 0}, {1, 0}, {0, -1}, {0, 1} };
    for (int d = 0; d < 4; d++)
    {
        int dx = dirs[d][0];
        int dy = dirs[d][1];
        int xTemp = X_finales + dx;
        int yTemp = y_finales + dy;
        int dist = 1;

        while (inside_board(xTemp, yTemp) &&
               (tabla->board[xTemp][yTemp].TipoPieza == Nada || tabla->board[xTemp][yTemp].TipoPieza == trazo))
        {
            xTemp = xTemp + dx;
            yTemp = yTemp + dy;
            dist++;
        }

        if (!inside_board(xTemp, yTemp))
            continue;

        pieza q = tabla->board[xTemp][yTemp];
        if (q.TipoPieza != Torre)
            continue;
        if (xTemp == exX && yTemp == exY)
            continue;

        int Mov = dist;
        int xBack = X_finales - dx;
        int yBack = y_finales - dy;
        while (inside_board(xBack, yBack) &&
               (tabla->board[xBack][yBack].TipoPieza == Nada || tabla->board[xBack][yBack].TipoPieza == trazo))
        {
            Mov++;
            xBack = xBack - dx;
            yBack = yBack - dy;
        }

        if (Mov > minLargo)
            return true;
    }
    return false;
}

int PeajeTorre(tablero *tabla, int X_inicial, int y_inicial, int X_finales, int y_finales, int minLargo, int peaje)
{
    int xTemp = X_finales - X_inicial;
    int yTemp = y_finales - y_inicial;

    // Solo trayectos rectos o diagonales cruzan casillas intermedias (el caballo salta)
    if (!(xTemp == 0 || yTemp == 0 || absolut(xTemp) == absolut(yTemp)))
        return 0;

    int stepX = (xTemp == 0) ? 0 : ((xTemp > 0) ? 1 : -1);
    int stepY = (yTemp == 0) ? 0 : ((yTemp > 0) ? 1 : -1);

    int totalPeaje = 0;
    int xCur = X_inicial + stepX;
    int yCur = y_inicial + stepY;

    while (xCur != X_finales || yCur != y_finales)
    {
        if (CarrilTorreCheck(tabla, xCur, yCur, X_inicial, y_inicial, minLargo))
        {
            totalPeaje = totalPeaje + peaje;
        }
        xCur = xCur + stepX;
        yCur = yCur + stepY;
    }
    return totalPeaje;
}

bool CasillaAtacada(tablero *tabla, int Color, int X_finales, int y_finales)
{
    if (!inside_board(X_finales, y_finales))
        return false;

    pieza destino = tabla->board[X_finales][y_finales];
    bool destVacio = (destino.TipoPieza == Nada || destino.TipoPieza == trazo);

    for (int i = 0; i < 8; i++)
    {
        for (int j = 0; j < 8; j++)
        {
            pieza p = tabla->board[i][j];
            if (p.TipoPieza == Nada || p.TipoPieza == trazo || (int)p.Color != Color)
                continue;
            // Una pieza no puede comer a una de su propio color
            if (!destVacio && destino.Color == p.Color)
                continue;

            bool pass = false;
            switch (p.TipoPieza)
            {
            case Peon:
                pass = PeonMove_check(tabla, i, j, X_finales, y_finales);
                break;
            case Caballo:
                pass = CaballoCheck(tabla, i, j, X_finales, y_finales);
                break;
            case Alfil:
                pass = AlfilCheck(tabla, i, j, X_finales, y_finales) &&
                       checkTrajAlfil(tabla, i, j, X_finales, y_finales);
                break;
            case Torre:
                pass = TorreCheck(tabla, i, j, X_finales, y_finales) &&
                       checkTrajTorre(tabla, i, j, X_finales, y_finales);
                break;
            case Reina:
                pass = ReinaCheck(tabla, i, j, X_finales, y_finales) &&
                       checkTrajReina(tabla, i, j, X_finales, y_finales);
                break;
            case Rey:
                pass = ReyCheck(tabla, i, j, X_finales, y_finales);
                break;
            default:
                break;
            }
            if (pass)
                return true;
        }
    }
    return false;
}

bool CasillaDefendida(tablero *tabla, int Color, int X_finales, int y_finales)
{
    if (!inside_board(X_finales, y_finales))
        return false;

    pieza guardada = tabla->board[X_finales][y_finales];
    pieza senuelo;
    senuelo.TipoPieza = Peon;
    senuelo.Color = (Color == White) ? Black : White;
    senuelo.turno = 1;

    tabla->board[X_finales][y_finales] = senuelo;
    bool pass = CasillaAtacada(tabla, Color, X_finales, y_finales);
    tabla->board[X_finales][y_finales] = guardada;
    return pass;
}

bool EnroqueValido(tablero *tabla, int Color, int X_inicial, int y_inicial, int y_finales)
{
    if (CheckJaqueRey(tabla, X_inicial, y_inicial, Color))
        return false;

    int stepY = (y_finales > y_inicial) ? 1 : -1;
    pieza rey = tabla->board[X_inicial][y_inicial];
    pieza vacia = { Black, Nada, 0 };

    for (int yCur = y_inicial + stepY; ; yCur = yCur + stepY)
    {
        pieza guardada = tabla->board[X_inicial][yCur];
        tabla->board[X_inicial][yCur] = rey;
        tabla->board[X_inicial][y_inicial] = vacia;

        int atacado = CheckJaqueRey(tabla, X_inicial, yCur, Color);

        tabla->board[X_inicial][y_inicial] = rey;
        tabla->board[X_inicial][yCur] = guardada;

        if (atacado)
            return false;
        if (yCur == y_finales)
            break;
    }
    return true;
}

int CosteMovimiento(tablero *tabla, int Color, int X_inicial, int y_inicial, int X_finales, int y_finales,
                    int costeBase, int recargoJaque, int rachaPeon, int descCaballo,
                    int rachaReina, int minReina, int minLargoTorre, int peajeTorre, int cuponGratis)
{
    if (cuponGratis)
        return 0;

    pieza origen = tabla->board[X_inicial][y_inicial];
    pieza destino = tabla->board[X_finales][y_finales];
    bool hayCaptura = (destino.TipoPieza != Nada && destino.TipoPieza != trazo && destino.Color != origen.Color);

    // Recargo si el rey de este bando esta en jaque
    int recargo = 0;
    for (int i = 0; i < 8; i++)
    {
        for (int j = 0; j < 8; j++)
        {
            pieza k = tabla->board[i][j];
            if (k.TipoPieza == Rey && (int)k.Color == Color)
            {
                if (CheckJaqueRey(tabla, i, j, Color))
                    recargo = recargoJaque;
                break;
            }
        }
    }

    int base = costeBase;
    // Reina: cada captura abarata sus movimientos en 1 hasta el suelo minReina
    if (origen.TipoPieza == Reina)
    {
        int suelo = (minReina < costeBase) ? minReina : costeBase;
        int rebajado = base - rachaReina;
        base = (rebajado > suelo) ? rebajado : suelo;
    }

    int coste = base + recargo;

    // Peon movido varias veces seguidas: +1 acumulativo por racha
    if (origen.TipoPieza == Peon && rachaPeon > 0)
    {
        coste = coste + rachaPeon;
    }

    // Caballo: despues de comer, su siguiente salto sin captura cuesta 1 menos
    if (origen.TipoPieza == Caballo && !hayCaptura && descCaballo)
    {
        coste = coste - 1;
    }

    // Peaje por cruzar carriles abiertos de torre
    coste = coste + PeajeTorre(tabla, X_inicial, y_inicial, X_finales, y_finales, minLargoTorre, peajeTorre);

    if (coste < 0)
        coste = 0;

    return coste;
}

/* =========================================================================
   PUENTE WEBASSEMBLY: conecta public/engine.js con tablero *tabla en C
   Codificacion empaquetada de cada movimiento (int de 32 bits):
     bits 0..2  : fila destino (0..7)
     bits 3..5  : col destino  (0..7)
     bit  6     : 1 si es captura (cap)
     bits 7..8  : 0 normal, 1 enroque corto ('k'), 2 enroque largo ('q')
   ========================================================================= */
static int move_buf[64];
static int move_cnt = 0;

WASM_EXPORT("wasm_init")
void wasm_init(void)
{
    set(&global_tabla);
}

WASM_EXPORT("wasm_clear_board")
void wasm_clear_board(void)
{
    if (!global_tabla.board)
        set(&global_tabla);
    for (int i = 0; i < 8; i++)
    {
        for (int j = 0; j < 8; j++)
        {
            global_tabla.board[i][j].TipoPieza = Nada;
            global_tabla.board[i][j].Color = Black;
            global_tabla.board[i][j].turno = 0;
        }
    }
}

WASM_EXPORT("wasm_set_cell")
void wasm_set_cell(int r, int c, int tipo, int color, int turno)
{
    if (!inside_board(r, c))
        return;
    global_tabla.board[r][c].TipoPieza = (enum Tipo)tipo;
    global_tabla.board[r][c].Color = (enum Color)color;
    global_tabla.board[r][c].turno = turno;
}

static void collect_with_ptrs(
    int r, int c,
    bool (*checkFunc)(tablero*, int, int, int, int),
    bool (*checkTrac)(tablero*, int, int, int, int))
{
    /* Usa possiblemov / possiblemovVoid originales para marcar casillas vacias
       con trazo, y comprueba capturas enemigas con los mismos punteros a funcion. */
    if (checkTrac)
        possiblemov(&global_tabla, r, c, checkFunc, checkTrac, 0);
    else
        possiblemovVoid(&global_tabla, r, c, checkFunc, 0);

    pieza origen = global_tabla.board[r][c];
    for (int i = 0; i < 8; i++)
    {
        for (int j = 0; j < 8; j++)
        {
            pieza dst = global_tabla.board[i][j];
            if (dst.TipoPieza == trazo)
            {
                int castle = 0;
                if (origen.TipoPieza == Rey && c == 4 && i == r)
                {
                    if (j == 6) castle = 1;
                    else if (j == 2) castle = 2;
                }
                move_buf[move_cnt++] = (i & 7) | ((j & 7) << 3) | (castle << 7);
            }
            else if (dst.TipoPieza != Nada && dst.Color != origen.Color)
            {
                bool ok = checkFunc(&global_tabla, r, c, i, j) &&
                          (!checkTrac || checkTrac(&global_tabla, r, c, i, j));
                if (ok)
                {
                    move_buf[move_cnt++] = (i & 7) | ((j & 7) << 3) | (1 << 6);
                }
            }
        }
    }
    clean(&global_tabla);
}

WASM_EXPORT("wasm_gen_moves")
int wasm_gen_moves(int X_inicial, int y_inicial)
{
    move_cnt = 0;
    if (!inside_board(X_inicial, y_inicial))
        return 0;

    pieza p = global_tabla.board[X_inicial][y_inicial];
    if (p.TipoPieza == Nada || p.TipoPieza == trazo)
        return 0;

    switch (p.TipoPieza)
    {
    case Peon:
        collect_with_ptrs(X_inicial, y_inicial, &PeonMove_check, 0);
        break;
    case Caballo:
        collect_with_ptrs(X_inicial, y_inicial, &CaballoCheck, 0);
        break;
    case Alfil:
        collect_with_ptrs(X_inicial, y_inicial, &AlfilCheck, &checkTrajAlfil);
        break;
    case Torre:
        collect_with_ptrs(X_inicial, y_inicial, &TorreCheck, &checkTrajTorre);
        break;
    case Reina:
        collect_with_ptrs(X_inicial, y_inicial, &ReinaCheck, &checkTrajReina);
        break;
    case Rey:
        collect_with_ptrs(X_inicial, y_inicial, &ReyCheck, 0);
        break;
    default:
        break;
    }
    return move_cnt;
}

WASM_EXPORT("wasm_get_move")
int wasm_get_move(int idx)
{
    if (idx < 0 || idx >= move_cnt)
        return -1;
    return move_buf[idx];
}

WASM_EXPORT("wasm_in_check")
int wasm_in_check(int color)
{
    for (int i = 0; i < 8; i++)
    {
        for (int j = 0; j < 8; j++)
        {
            pieza p = global_tabla.board[i][j];
            if (p.TipoPieza == Rey && (int)p.Color == color)
            {
                return CheckJaqueRey(&global_tabla, i, j, color);
            }
        }
    }
    return 0;
}

WASM_EXPORT("wasm_rook_toll")
int wasm_rook_toll(int X_inicial, int y_inicial, int X_finales, int y_finales, int minLargo, int peaje)
{
    return PeajeTorre(&global_tabla, X_inicial, y_inicial, X_finales, y_finales, minLargo, peaje);
}

WASM_EXPORT("wasm_castle_ok")
int wasm_castle_ok(int Color, int X_inicial, int y_inicial, int y_finales)
{
    return EnroqueValido(&global_tabla, Color, X_inicial, y_inicial, y_finales) ? 1 : 0;
}

WASM_EXPORT("wasm_sq_attacked")
int wasm_sq_attacked(int Color, int X_finales, int y_finales)
{
    return CasillaAtacada(&global_tabla, Color, X_finales, y_finales) ? 1 : 0;
}

WASM_EXPORT("wasm_sq_defended")
int wasm_sq_defended(int Color, int X_finales, int y_finales)
{
    return CasillaDefendida(&global_tabla, Color, X_finales, y_finales) ? 1 : 0;
}

WASM_EXPORT("wasm_move_cost")
int wasm_move_cost(int Color, int X_inicial, int y_inicial, int X_finales, int y_finales,
                   int costeBase, int recargoJaque, int rachaPeon, int descCaballo,
                   int rachaReina, int minReina, int minLargoTorre, int peajeTorre, int cuponGratis)
{
    return CosteMovimiento(&global_tabla, Color, X_inicial, y_inicial, X_finales, y_finales,
                           costeBase, recargoJaque, rachaPeon, descCaballo,
                           rachaReina, minReina, minLargoTorre, peajeTorre, cuponGratis);
}
