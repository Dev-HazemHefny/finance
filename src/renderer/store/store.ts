import { configureStore, createSlice, type PayloadAction } from '@reduxjs/toolkit';

import type { LoginResponse } from '@shared/contracts/types';

interface AppState {
  user: LoginResponse['user'] | null;
  locale: 'ar' | 'en';
  theme: 'light' | 'dark';
}

const initialState: AppState = {
  user: null,
  locale: 'en',
  theme: 'light',
};

const appSlice = createSlice({
  name: 'app',
  initialState,
  reducers: {
    setUser(state, action: PayloadAction<AppState['user']>) {
      state.user = action.payload;
    },
    setLocale(state, action: PayloadAction<'ar' | 'en'>) {
      state.locale = action.payload;
    },
    setTheme(state, action: PayloadAction<'light' | 'dark'>) {
      state.theme = action.payload;
    },
  },
});

export const { setLocale, setTheme, setUser } = appSlice.actions;
export const store = configureStore({
  reducer: {
    app: appSlice.reducer,
  },
});

export type RootState = ReturnType<typeof store.getState>;
