import { configureStore, createSlice, type PayloadAction } from '@reduxjs/toolkit';

interface AppState {
  locale: 'ar' | 'en';
  theme: 'light' | 'dark';
}

const initialState: AppState = {
  locale: 'en',
  theme: 'light',
};

const appSlice = createSlice({
  name: 'app',
  initialState,
  reducers: {
    setLocale(state, action: PayloadAction<'ar' | 'en'>) {
      state.locale = action.payload;
    },
    setTheme(state, action: PayloadAction<'light' | 'dark'>) {
      state.theme = action.payload;
    },
  },
});

export const { setLocale, setTheme } = appSlice.actions;
export const store = configureStore({
  reducer: {
    app: appSlice.reducer,
  },
});

export type RootState = ReturnType<typeof store.getState>;
